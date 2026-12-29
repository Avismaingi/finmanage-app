"""HDFC Regalia Gold credit-card statement parser (Emailstatements.cards@hdfcbank.net).

    Credit Card No. 123456XXXXXX3333
    Statement Date 13 Aug, 2026   Billing Period 14 Jul, 2026 - 13 Aug, 2026
    TOTAL AMOUNT DUE  C20,000.00   MINIMUM DUE C1,000.00   DUE DATE 02 Sep, 2026
    Domestic Transactions
    DATE & TIME              TRANSACTION DESCRIPTION   REWARDS  AMOUNT  PI
    13/07/2026| 21:52 ZOMATOGURGAON              + 5    C 250.00 l
    26/07/2026| 10:48 BPPY CC PAYMENT ...        + C 15,000.00 l   (a payment = credit)

The rupee sign renders as "C". There's no running balance; direction comes from
the description (payments/reversals/refunds are credits, everything else a
purchase). Card ··3333 matches the HDFC card email alerts, so rows reconcile
(upgrade) rather than duplicate.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from finmanage.adapters.email.base import ParsedTxn
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_CARD_RE = re.compile(r"Credit Card No\.\s*\d+X+(\d{4})")
_STMT_DATE_RE = re.compile(r"Statement Date\s+(\d{1,2} [A-Za-z]{3}, \d{4})")
_PERIOD_RE = re.compile(
    r"Billing Period\s+(\d{1,2} [A-Za-z]{3}, \d{4})\s*-\s*(\d{1,2} [A-Za-z]{3}, \d{4})"
)
# Total due = the amount just above the "C.. C.. + .." components formula line.
_TOTAL_DUE_RE = re.compile(r"C\s?([\d,]+\.\d{2})\s*\n\s*C[\d,]+\.\d{2}\s+C[\d,]+\.\d{2}\s*\+")
# Minimum due + due date sit together: "C1,000.00 02 Sep, 2026".
_MIN_DUE_RE = re.compile(r"C\s?([\d,]+\.\d{2})\s+(\d{1,2} [A-Za-z]{3}, \d{4})")
# A spend row: date| time, description (+ reward pts), C amount.
_TXN_RE = re.compile(
    r"^(\d{2}/\d{2}/\d{4})\|\s*\d{1,2}:\d{2}\s+(.+?)\s+(?:\+\s*\d+\s+)?C\s?([\d,]+\.\d{2})"
)
_CREDIT_WORDS = ("payment", "reversal", "refund", "cashback", "received")


class HdfcCardStatementParser:
    vendor = "hdfc"
    secret_key = "hdfc_cc"

    def matches(self, doc: StatementDoc) -> bool:
        sender = doc.from_addr.lower()
        return "hdfc" in sender and "credit card statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        card_m = _CARD_RE.search(text)
        period_m = _PERIOD_RE.search(text)
        min_m = _MIN_DUE_RE.search(text)

        period_start = _hdfc_date(period_m.group(1)) if period_m else None
        period_end = _hdfc_date(period_m.group(2)) if period_m else None
        if period_end is None:
            sd = _STMT_DATE_RE.search(text)
            period_end = _hdfc_date(sd.group(1)) if sd else None

        return ParsedStatement(
            vendor=self.vendor,
            account_number=card_m.group(1) if card_m else None,
            account_kind="credit_card",
            txns=self._parse_txns(text.splitlines()),
            period_start=period_start,
            period_end=period_end,
            total_due=_amount(_TOTAL_DUE_RE.search(text)),
            min_due=_amount(min_m, group=1),
            due_date=_hdfc_date(min_m.group(2)) if min_m else None,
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
            desc = re.sub(r"\s+", " ", m.group(2)).strip(" +")
            is_credit = any(w in desc.lower() for w in _CREDIT_WORDS)
            txns.append(
                ParsedTxn(
                    amount=amount,
                    direction=Direction.CREDIT if is_credit else Direction.DEBIT,
                    merchant_raw=desc[:80] or "Unknown",
                    txn_at=txn_at,
                    last4=None,
                    channel="credit_card",
                )
            )
        return txns


def _hdfc_date(s: str) -> date | None:
    try:
        return datetime.strptime(s.strip(), "%d %b, %Y").date()
    except ValueError:
        return None


def _amount(m: re.Match[str] | None, *, group: int = 1) -> Decimal | None:
    if not m:
        return None
    try:
        return Decimal(m.group(group).replace(",", ""))
    except InvalidOperation:
        return None
