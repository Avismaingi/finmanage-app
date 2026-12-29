"""Bank of Baroda e-statement parser (from estatement@bankofbaroda.bank.in).

BoB statements are a running-balance ledger:

    DATE        NARRATION                    CHQ.NO.  WITHDRAWAL(DR)  DEPOSIT(CR)  BALANCE
    01-08-2026  Opening Balance                                                     10000.00 Cr
    04-08-2026  …Int.Pd:01-05-2026 to 31-07-2026                         100.00     10100.00 Cr
    31-08-2026  Closing Balance                                                     10100.00 Cr

Parsing strategy — **balance delta, not columns.** pdfplumber's table extraction
drops rows whose narration wraps across lines, and text loses column alignment, so
withdrawal-vs-deposit can't be read positionally. Instead we anchor on the running
balance that ends every row ("… Cr"/"… Dr"): the signed change from the previous
balance gives both the amount *and* the direction, and self-validates the figure.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal, InvalidOperation

from finmanage.adapters.email.base import ParsedTxn
from finmanage.adapters.email.parsers._common import detect_channel
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_BALANCE_RE = re.compile(r"([\d,]+\.\d{2})\s*(Cr|Dr)\b", re.IGNORECASE)
_DATE_RE = re.compile(r"\b(\d{2}-\d{2}-\d{4})\b")
_AMOUNT_RE = re.compile(r"\b(\d[\d,]*\.\d{2})\b")
_ACCOUNT_RE = re.compile(
    r"Savings Account\s+(\d{6,})|SAVINGS ACCOUNT\s*-\s*(\d{6,})", re.IGNORECASE
)
# Rows that set/repeat the running balance but aren't transactions.
_BALANCE_MARKERS = ("opening balance", "brought forward", "closing balance", "carried forward")
# Where the transaction ledger ends on a page.
_SECTION_END_RE = re.compile(
    r"summary of term deposits|abbreviations|nominee details|page \d", re.IGNORECASE
)


class BobStatementParser:
    vendor = "bob"
    secret_key = "bob"

    def matches(self, doc: StatementDoc) -> bool:
        sender = doc.from_addr.lower()
        if "bankofbaroda" not in sender and "barodamail" not in sender:
            return False
        # Exclude other BoB mail with attachments (e.g. TDS certificates, whose
        # password differs) — only the account statement carries "statement".
        return "statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        acct = self._account_number(text)
        txns = self._parse_ledger(text)
        return ParsedStatement(
            vendor=self.vendor, account_number=acct, account_kind="bank", txns=txns
        )

    def _account_number(self, text: str) -> str | None:
        m = _ACCOUNT_RE.search(text)
        return (m.group(1) or m.group(2)) if m else None

    def _parse_ledger(self, text: str) -> list[ParsedTxn]:
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        # Start after the ledger header row.
        try:
            start = next(
                i
                for i, ln in enumerate(lines)
                if re.search(r"\bDATE\b.*NARRATION.*BALANCE", ln, re.IGNORECASE)
            )
        except StopIteration:
            return []

        txns: list[ParsedTxn] = []
        prev_bal: Decimal | None = None
        buf: list[str] = []  # narration fragments accumulated for the current row

        for ln in lines[start + 1 :]:
            if _SECTION_END_RE.search(ln):
                break
            mb = _BALANCE_RE.search(ln)
            if not mb:
                buf.append(ln)
                continue

            bal = self._signed_balance(mb)
            low = ln.lower()
            if any(marker in low for marker in _BALANCE_MARKERS):
                # Opening/brought-forward seeds the running balance; closing ends it.
                if "opening" in low or "brought" in low:
                    prev_bal = bal
                buf = []
                continue

            line_wo_bal = ln[: mb.start()] + ln[mb.end() :]
            txn = self._row_to_txn(buf, line_wo_bal, bal, prev_bal)
            if txn is not None:
                txns.append(txn)
            prev_bal = bal
            buf = []

        return txns

    def _row_to_txn(
        self,
        buf: list[str],
        line_wo_bal: str,
        bal: Decimal,
        prev_bal: Decimal | None,
    ) -> ParsedTxn | None:
        blob = " ".join([*buf, line_wo_bal])
        dm = _DATE_RE.search(line_wo_bal) or _DATE_RE.search(" ".join(buf))
        if dm is None:
            return None  # not a real ledger row
        try:
            txn_at = datetime.strptime(dm.group(1), "%d-%m-%Y")
        except ValueError:
            return None

        if prev_bal is None:
            # No opening balance seen — fall back to the amount printed on the row.
            amt = self._row_amount(line_wo_bal)
            if amt is None:
                return None
            amount, direction = amt, Direction.DEBIT
        else:
            delta = bal - prev_bal
            if delta == 0:
                return None
            amount = abs(delta)
            direction = Direction.CREDIT if delta > 0 else Direction.DEBIT

        return ParsedTxn(
            amount=amount,
            direction=direction,
            merchant_raw=_clean_narration(blob),
            txn_at=txn_at,
            last4=None,  # set by the caller from the statement's account number
            channel=detect_channel(blob),
            running_balance=bal,
            account_kind="bank",
        )

    @staticmethod
    def _signed_balance(m: re.Match[str]) -> Decimal:
        val = Decimal(m.group(1).replace(",", ""))
        return val if m.group(2).lower() == "cr" else -val

    @staticmethod
    def _row_amount(line_wo_bal: str) -> Decimal | None:
        m = _AMOUNT_RE.search(_DATE_RE.sub("", line_wo_bal))
        if not m:
            return None
        try:
            return Decimal(m.group(1).replace(",", ""))
        except InvalidOperation:
            return None


# Short, common BoB narration codes → readable labels.
_CODE_LABELS = {
    "int.pd": "Interest paid",
    "int pd": "Interest paid",
    "chrg": "Charge",
    "mb": "Minimum balance charge",
}


def _clean_narration(raw: str) -> str:
    s = _DATE_RE.sub("", raw)
    s = _AMOUNT_RE.sub("", s)
    s = re.sub(r"^\d{6,}\s*:?", "", s.strip())  # drop a leading account number
    s = re.sub(r"\b(Cr|Dr)\b", "", s)
    s = re.sub(r"[\s:]+", " ", s).strip(" :-")
    if not s:
        return "Bank transaction"
    for code, label in _CODE_LABELS.items():
        if code in s.lower():
            return label
    return s[:80]
