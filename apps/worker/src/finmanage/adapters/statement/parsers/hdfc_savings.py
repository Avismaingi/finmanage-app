"""HDFC combined/savings statement parser (HDFC Bank Smart/Combined Email Statement).

    Account Number : 00000000001111
    Opening Balance : 2,00,000.00
    Txn Date   Narration                      Withdrawals  Deposits   Closing Balance
    02/08/2026 IMPS-100000000001-Account Holder 1,00,000.00 0.00      1,00,000.00
               SBIN-xxxxxxx2222-IMPS
    28/08/2026 FT-ACMESALARY...                0.00        50,000.00   1,50,000.00

Running-balance ledger → same balance-delta approach as BoB/SBI (closing balance is
the last amount on the row; its signed change gives amount + direction). Narrations
wrap across the following lines. Account ··1111 matches the HDFC A/c alerts.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal

from finmanage.adapters.email.base import ParsedTxn
from finmanage.adapters.email.parsers._common import detect_channel
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_ACCOUNT_RE = re.compile(r"Account Number\s*:\s*(\d{6,})")
_OPENING_RE = re.compile(r"Opening Balance\s*:\s*([\d,]+\.\d{2})")
_DATE_RE = re.compile(r"^(\d{2}/\d{2}/\d{4})\b")
_MONEY_RE = re.compile(r"\d[\d,]*\.\d{2}")
_HEADER_RE = re.compile(r"Txn Date\s+Narration", re.IGNORECASE)
_END_RE = re.compile(r"^SUMMARY\b", re.IGNORECASE)


class HdfcSavingsStatementParser:
    vendor = "hdfc"
    secret_key = "hdfc"

    def matches(self, doc: StatementDoc) -> bool:
        sender = doc.from_addr.lower()
        return "hdfc" in sender and "combined email statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        acct_m = _ACCOUNT_RE.search(text)
        return ParsedStatement(
            vendor=self.vendor,
            account_number=acct_m.group(1) if acct_m else None,
            account_kind="bank",
            txns=self._parse_ledger(text),
        )

    def _parse_ledger(self, text: str) -> list[ParsedTxn]:
        lines = [ln.rstrip() for ln in text.splitlines()]
        om = _OPENING_RE.search(text)
        if om is None:
            return []

        # Pass 1: collect each row (date + closing balance) with its narration, which
        # wraps onto the FOLLOWING lines (HDFC wraps after the amounts, unlike SBI).
        rows: list[tuple[str, list[str], Decimal]] = []
        in_section = False
        for ln in lines:
            if _HEADER_RE.search(ln):
                in_section = True
                continue
            if not in_section:
                continue
            if _END_RE.match(ln.strip()):
                break
            dm = _DATE_RE.match(ln.strip())
            monies = _MONEY_RE.findall(ln)
            if dm and monies:
                head = re.split(r"\s+\d[\d,]*\.\d{2}", _DATE_RE.sub("", ln.strip()).strip())[0]
                rows.append((dm.group(1), [head], Decimal(monies[-1].replace(",", ""))))
            elif not monies and ln.strip() and rows:
                rows[-1][1].append(ln.strip())  # wrapped narration → the current row

        # Pass 2: balance delta gives amount + direction.
        txns: list[ParsedTxn] = []
        prev_bal = Decimal(om.group(1).replace(",", ""))
        for date_s, narr_parts, bal in rows:
            txn = self._make(date_s, " ".join(narr_parts), bal, prev_bal)
            if txn is not None:
                txns.append(txn)
            prev_bal = bal
        return txns

    def _make(
        self, date_s: str, narration: str, bal: Decimal, prev_bal: Decimal
    ) -> ParsedTxn | None:
        delta = bal - prev_bal
        if delta == 0:
            return None
        try:
            txn_at = datetime.strptime(date_s, "%d/%m/%Y")
        except ValueError:
            return None
        return ParsedTxn(
            amount=abs(delta),
            direction=Direction.CREDIT if delta > 0 else Direction.DEBIT,
            merchant_raw=_clean(narration),
            txn_at=txn_at,
            last4=None,
            channel=detect_channel(narration),
            running_balance=bal,
            account_kind="bank",
        )


def _clean(raw: str) -> str:
    s = re.sub(r"\s+", " ", raw).strip()
    if "salary" in s.lower():
        return "Salary"
    parts = [p for p in s.split("-") if p]
    head = parts[0].upper() if parts else ""
    if head.startswith("IMPS") and len(parts) >= 3:
        payee = parts[2]
    elif head.startswith("FT") and len(parts) >= 2:
        payee = parts[1]
    else:
        payee = s
    payee = re.split(r"\bValue Dt\b", payee)[0]  # drop the "Value Dt … Ref …" tail
    payee = re.sub(r"\b\d{6,}\b", "", payee)  # drop long ref numbers
    payee = re.sub(r"\s+", " ", payee).strip(" -")
    return payee[:60] or "Bank transaction"
