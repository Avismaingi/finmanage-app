"""ICICI Bank credit-card spend alert parser.

Tuned to real ICICI alerts (from ``credit_cards@icicibank.com``). Observed body:

    Your ICICI Bank Credit Card XX4444 has been used for a transaction of
    INR 1,234.56 on Sep 21, 2025 at 09:21:18. Info: AMAZON PAY IN E COMMERCE.
    The Available Credit Limit on your card is INR 98,765.44 ...

Notes that drove this parser:
- The merchant follows "Info: " and runs to the next period — NOT "at …", which
  here is the transaction *time* ("at 09:21:18").
- The body carries several INR amounts (available/total credit limit); the
  transaction amount is the first, which ``extract_amount`` returns.
- The date is month-first ("Sep 21, 2025"), handled in ``_common``.
"""

from __future__ import annotations

import re

from finmanage.spend.models import Direction

from ..base import EmailMessage, ParsedTxn
from ._common import extract_amount, extract_date, extract_last4

# "Info: AMAZON PAY IN E COMMERCE." — the merchant, up to the next period.
_MERCHANT_RE = re.compile(r"\binfo:\s*(.+?)\.", re.IGNORECASE | re.DOTALL)
# Legacy/redacted shape "at Zomato." — but never a bare time ("at 09:21").
_MERCHANT_FALLBACK_RE = re.compile(
    r"\bat\s+(?!\d{1,2}:\d{2})(.+?)(?:\.|\s+on\b|\s+info\b|$)", re.IGNORECASE
)


class IciciCardParser:
    vendor = "icici"

    def matches(self, msg: EmailMessage) -> bool:
        sender = msg.from_addr.lower()
        if "icicibank" not in sender and "icici" not in sender:
            return False
        body = msg.body_text.lower()
        return "credit card" in body and (
            "transaction" in body or "spent" in body or "used for" in body
        )

    def parse(self, msg: EmailMessage) -> list[ParsedTxn]:
        amount = extract_amount(msg.body_text)
        if amount is None:
            return []
        m = _MERCHANT_RE.search(msg.body_text) or _MERCHANT_FALLBACK_RE.search(msg.body_text)
        merchant = _clean_merchant(m.group(1)) if m else "Unknown merchant"
        return [
            ParsedTxn(
                amount=amount,
                direction=Direction.DEBIT,
                merchant_raw=merchant,
                txn_at=extract_date(msg.body_text, fallback=msg.received_at),
                last4=extract_last4(msg.body_text),
                channel="credit_card",
            )
        ]


def _clean_merchant(raw: str) -> str:
    return re.sub(r"\s+", " ", raw).strip() or "Unknown merchant"
