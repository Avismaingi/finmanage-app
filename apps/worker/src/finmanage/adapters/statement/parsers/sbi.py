"""SBI e-statement parser (from cbssbi.cas@alerts.sbi.co.in).

SBI's "E-account statement" is a multi-page PDF; the ledger (page 4+) is:

    Date        Transaction Reference ...           Credit    Debit     Balance
    Your Opening Balance on 01-12-25: 10000.00
    03-12-25    UPI/DR/100000000003/SWIGGY/...      -       1000.00    9000.00
    03-12-25    IMPS/100000000004/RE1-XX000-ACCOUNT..  5000.00   -       14000.00
                UPI/CR/100000000005/TESTUSER/.../Sent   (narration wraps above)
    07-12-25                                           500.00   -   14500.00

Same strategy as the BoB parser: **balance delta, not the Credit/Debit columns.**
The "-" placeholders and the reference column make positional parsing brittle, but
the running balance that ends every row is unambiguous — its signed change gives
the amount and direction, and validates the figure. Narrations sometimes wrap onto
the line above the amounts, so a bare narration line is buffered for the next row.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal

from finmanage.adapters.email.base import ParsedTxn
from finmanage.adapters.email.parsers._common import detect_channel
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_DATE_RE = re.compile(r"\b(\d{2}-\d{2}-\d{2})\b")
_MONEY_RE = re.compile(r"\d[\d,]*\.\d{2}")
_OPENING_RE = re.compile(r"on\s+\d{2}-\d{2}-\d{2}\s*:\s*([\d,]+\.\d{2})", re.IGNORECASE)
# The savings account masked as "XXXXXXX2222" — anchored to the ledger/holding
# sections so it's never confused with the "Customer XXXXXXX0000" id in the header.
_ACCOUNT_ANCHORED_RE = re.compile(
    r"(?:TRANSACTION DETAILS|SAVINGS?\s+ACCOUNTS?)[^X]{0,250}X{3,}(\d{4})", re.IGNORECASE
)
_ACCOUNT_FALLBACK_RE = re.compile(r"X{4,}(\d{4})")
_HEADER_RE = re.compile(r"\bDate\b.*Transaction.*Balance", re.IGNORECASE)
# Lines that are headers/footers/section chrome, never a transaction.
_SKIP = (
    "welcome",
    "customer",
    "as on",
    "balance summary",
    "transaction accounts",
    "other investments",
    "transaction details",
    "name of the account",
    "address",
    "mode of operation",
    "branch",
    "micr",
    "ifsc",
    "nominee",
    "available balance",
    "multi-option",
    "transaction overview",
    "visit",
    "customer care",
    "of 5",
    "of 6",
    "please do not share",
)


class SbiStatementParser:
    vendor = "sbi"
    secret_key = "sbi"

    def matches(self, doc: StatementDoc) -> bool:
        sender = doc.from_addr.lower()
        if "sbi" not in sender:  # name only — SBI mail moved to alerts.sbi.bank.in
            return False
        return "statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        acct = self._account_number(text)
        txns = self._parse_ledger(text)
        return ParsedStatement(
            vendor=self.vendor, account_number=acct, account_kind="bank", txns=txns
        )

    def _account_number(self, text: str) -> str | None:
        # Anchor on the ledger/holding sections so we get the account, not the
        # customer id in the page header.
        m = _ACCOUNT_ANCHORED_RE.search(text)
        if m:
            return m.group(1)
        m = _ACCOUNT_FALLBACK_RE.search(text)
        return m.group(1) if m else None

    def _parse_ledger(self, text: str) -> list[ParsedTxn]:
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]

        opening = self._opening_balance(lines)
        if opening is None:
            return []  # without the opening balance the delta chain can't start

        txns: list[ParsedTxn] = []
        prev_bal = opening
        pending_narration = ""
        in_section = False

        for ln in lines:
            low = ln.lower()
            if _HEADER_RE.search(ln):
                in_section = True
                pending_narration = ""
                continue
            if not in_section:
                continue
            if any(s in low for s in _SKIP) or "opening balance" in low:
                pending_narration = ""
                continue

            has_date = _DATE_RE.search(ln) is not None
            monies = _MONEY_RE.findall(ln)

            # A transaction row has a date and at least the balance figure.
            if has_date and monies:
                bal = Decimal(monies[-1].replace(",", ""))
                inline = self._narration(ln)
                narration = inline or pending_narration
                txn = self._make_txn(ln, narration, bal, prev_bal)
                if txn is not None:
                    txns.append(txn)
                    prev_bal = bal
                pending_narration = ""
            elif not monies:
                # A bare narration line (wrapped above the amounts) — hold it.
                pending_narration = ln

        return txns

    def _opening_balance(self, lines: list[str]) -> Decimal | None:
        for ln in lines:
            m = _OPENING_RE.search(ln)
            if m:
                return Decimal(m.group(1).replace(",", ""))
        return None

    def _make_txn(
        self, line: str, narration: str, bal: Decimal, prev_bal: Decimal
    ) -> ParsedTxn | None:
        delta = bal - prev_bal
        if delta == 0:
            return None
        dm = _DATE_RE.search(line)
        if dm is None:
            return None
        try:
            txn_at = datetime.strptime(dm.group(1), "%d-%m-%y")
        except ValueError:
            return None
        return ParsedTxn(
            amount=abs(delta),
            direction=Direction.CREDIT if delta > 0 else Direction.DEBIT,
            merchant_raw=_clean_narration(narration),
            txn_at=txn_at,
            last4=None,  # set by the caller from the account number
            channel=detect_channel(narration),
            running_balance=bal,
            account_kind="bank",
        )

    @staticmethod
    def _narration(line: str) -> str:
        # Everything from after the leading date up to the first amount/placeholder run.
        s = _DATE_RE.sub("", line, count=1)
        s = re.split(r"\s+-\s+|\s{2,}", s)[0]  # stop at the first "-" column or wide gap
        return s.strip()


def _clean_narration(raw: str) -> str:
    """Pull a readable payee out of an SBI UPI/IMPS narration."""
    s = raw.strip()
    if not s:
        return "Bank transaction"
    parts = [p for p in s.split("/") if p]
    head = parts[0].upper() if parts else ""
    if head.startswith("UPI") and len(parts) >= 4:
        payee = parts[3].strip()
    elif head.startswith("IMPS") and len(parts) >= 3:
        payee = parts[2].strip()
    else:
        payee = s
    payee = re.sub(r"\s+", " ", payee).strip(" -")
    return payee[:60] or "Bank transaction"
