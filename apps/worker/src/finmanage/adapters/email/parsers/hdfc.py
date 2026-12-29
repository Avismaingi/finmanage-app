"""HDFC Bank credit-card spend alert parser.

Tuned to real HDFC InstaAlerts (from ``alerts@hdfcbank.net``). Observed shape:

    Subject: Rs.500.00 debited via Credit Card **3333
    Body:    ... Rs.500.00 is debited from your HDFC Bank Credit Card ending 3333
             towards ZEPTO MARKETPLACE PRIV on 20 Mar, 2026 at 19:45:46. ...

Notes that drove this parser:
- The verb is "debited"/"credited" (a refund), NOT "spent".
- The merchant follows "towards …" (older published templates used "at …"); we
  accept both so redacted fixtures and any legacy alerts still parse.
- The body arrives as tag-stripped HTML, so it carries CSS/whitespace noise —
  the regexes anchor on the transaction sentence, not on line structure.
- The amount, card and (for debits) merchant appear in the subject too, so we
  search subject + body together as a safety net.
"""

from __future__ import annotations

import re

from finmanage.spend.models import Direction

from ..base import EmailMessage, ParsedTxn
from ._common import extract_amount, extract_date, extract_last4

# "towards ZEPTO MARKETPLACE PRIV on 20 Mar" / legacy "at SWIGGY on 13-09-2026".
# Stop at " on " so the trailing date/time never bleeds into the merchant.
_MERCHANT_RE = re.compile(r"\b(?:towards|at)\s+(.+?)\s+on\b", re.IGNORECASE | re.DOTALL)

# The reliable credit-card marker: "Credit Card ending 3333" (body) or
# "Credit Card **3333" (subject). HDFC's *account* alerts ("Your A/c xxxx1111 is
# debited … IMPS Ref …") never carry this, so it cleanly separates card spend from
# bank-account transfers — the latter are handled by the account parser, not here.
_CC_CONTEXT_RE = re.compile(r"credit\s+card\s*(?:ending\s*)?\*{0,2}\s*\d{4}", re.IGNORECASE)


class HdfcCardParser:
    vendor = "hdfc"

    def matches(self, msg: EmailMessage) -> bool:
        sender = msg.from_addr.lower()
        if "hdfcbank" not in sender and "hdfc" not in sender:
            return False
        text = f"{msg.subject}\n{msg.body_text}"
        # Must be a *credit-card* transaction — not an A/c update, statement, or OTP.
        if not _CC_CONTEXT_RE.search(text):
            return False
        low = text.lower()
        return any(v in low for v in ("debited", "credited", "spent"))

    def parse(self, msg: EmailMessage) -> list[ParsedTxn]:
        # Subject carries amount + card cleanly; body carries the merchant + date.
        blob = f"{msg.subject}\n{msg.body_text}"

        amount = extract_amount(blob)
        if amount is None:
            return []

        # "credited" is a refund/reversal; everything else is a debit.
        low = blob.lower()
        direction = (
            Direction.CREDIT if "credited" in low and "debited" not in low else Direction.DEBIT
        )

        # A real transaction alert always names the merchant ("towards X on …").
        # Its absence means an e-mandate notice ("upcoming Auto payment …") or a
        # "paid via e-mandate" confirmation — a *future* or *duplicate* event, not a
        # new transaction — so skip it rather than record an "Unknown merchant".
        merchant_m = _MERCHANT_RE.search(msg.body_text) or _MERCHANT_RE.search(blob)
        if merchant_m is None:
            return []
        merchant = _clean_merchant(merchant_m.group(1))

        return [
            ParsedTxn(
                amount=amount,
                direction=direction,
                merchant_raw=merchant,
                txn_at=extract_date(blob, fallback=msg.received_at),
                last4=extract_last4(blob),
                channel="credit_card",
            )
        ]


def _clean_merchant(raw: str) -> str:
    """Collapse the whitespace that tag-stripped HTML leaves behind."""
    return re.sub(r"\s+", " ", raw).strip() or "Unknown merchant"
