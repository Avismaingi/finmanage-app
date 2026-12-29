"""ICICI Amazon Pay credit-card statement parser (credit_cards@icicibank.com).

Unlike the bank statements there's no running balance — a credit-card statement
lists purchases and payments and a billing summary. Direction comes from the "CR"
suffix (payments/refunds are credits; everything else is a purchase/debit).

    STATEMENT DATE  March 12, 2026
    PAYMENT DUE DATE March 30, 2026
    Total Amount due `1.00   Minimum Amount due `1.00
    Statement period : February 13, 2026 to March 12, 2026
    Date        SerNo.       Transaction Details      Points  Amount (in `)
    16/02/2026  10000000001  BBPS Payment received    0       1,500.00 CR
    05/03/2026  10000000002  AMAZON MUMBAI IN         0       1.00

Rows reconcile against the ICICI card email alerts (same card ··4444), upgrading
them to confirmed and filling any months alerts missed.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from finmanage.adapters.email.base import ParsedTxn
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_CARD_RE = re.compile(r"\d{4}X{6,}(\d{4})")
_MONTH_DATE = re.compile(r"([A-Z][a-z]+ \d{1,2}, \d{4})")
_PERIOD_RE = re.compile(
    r"Statement period\s*:\s*([A-Z][a-z]+ \d{1,2}, \d{4})\s*to\s*([A-Z][a-z]+ \d{1,2}, \d{4})"
)
_TOTAL_DUE_RE = re.compile(r"Total Amount due[^\d]*([\d,]+\.\d{2})")
_MIN_DUE_RE = re.compile(r"Minimum Amount due[^\d]*([\d,]+\.\d{2})")
# A transaction row: date, serial no, description, reward points, amount, opt CR.
_TXN_RE = re.compile(r"^(\d{2}/\d{2}/\d{4})\s+\d+\s+(.*?)\s+\d+\s+([\d,]+\.\d{2})\s*(CR)?\s*$")


class IciciCardStatementParser:
    vendor = "icici"
    secret_key = "icici_cc"

    def matches(self, doc: StatementDoc) -> bool:
        # Bank name only: ICICI moved these from credit_cards@icicibank.com to
        # credit_cards@icici.bank.in during 2026, which "icicibank" no longer matched.
        sender = doc.from_addr.lower()
        return "icici" in sender and "credit card statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        card_m = _CARD_RE.search(text)
        acct = card_m.group(1) if card_m else None

        period_start = period_end = due_date = None
        pm = _PERIOD_RE.search(text)
        if pm:
            period_start = _month_date(pm.group(1))
            period_end = _month_date(pm.group(2))
        # The two dates at the top are statement date (= period end) then due date.
        top = "\n".join(text.splitlines()[:15])
        top_dates = _MONTH_DATE.findall(top)
        if len(top_dates) >= 2:
            due_date = _month_date(top_dates[1])

        return ParsedStatement(
            vendor=self.vendor,
            account_number=acct,
            account_kind="credit_card",
            txns=self._parse_txns(text.splitlines()),
            period_start=period_start,
            period_end=period_end,
            total_due=_amount(_TOTAL_DUE_RE.search(text)),
            min_due=_amount(_MIN_DUE_RE.search(text)),
            due_date=due_date,
        )

    def _parse_txns(self, lines: list[str]) -> list[ParsedTxn]:
        txns: list[ParsedTxn] = []
        for ln in lines:
            m = _TXN_RE.match(ln.strip())
            if not m:
                continue
            try:
                amount = Decimal(m.group(3).replace(",", ""))
            except InvalidOperation:
                continue
            try:
                txn_at = datetime.strptime(m.group(1), "%d/%m/%Y")
            except ValueError:
                continue
            is_credit = m.group(4) == "CR"
            txns.append(
                ParsedTxn(
                    amount=amount,
                    direction=Direction.CREDIT if is_credit else Direction.DEBIT,
                    merchant_raw=re.sub(r"\s+", " ", m.group(2)).strip()[:80] or "Unknown",
                    txn_at=txn_at,
                    last4=None,
                    channel="credit_card",
                )
            )
        return txns


def _month_date(s: str) -> date | None:
    try:
        return datetime.strptime(s, "%B %d, %Y").date()
    except ValueError:
        return None


def _amount(m: re.Match[str] | None) -> Decimal | None:
    if not m:
        return None
    try:
        return Decimal(m.group(1).replace(",", ""))
    except InvalidOperation:
        return None
