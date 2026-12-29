"""HDFC Bank *account* alert parser (UPI / IMPS / NEFT / transfers).

Distinct from hdfc.py, which handles credit-card spend. HDFC also emails savings/
current-account movements. Two observed shapes (tag-stripped HTML):

    Your A/c xxxxxxxxxx1111 is debited for INR 1,00,000.00 on 01-10-25 and
    A/c xxxxxxx2222 is credited. (IMPS Ref No. 100000000002). Available balance ...

    INR 1,000.00 has been debited from your account ending xxxxxxxxxx1111 on
    18-12-25 and credited to the account ending xxNNNN ...

These are transfers, not card spend, so each carries a ``channel`` (imps/upi/neft/
…) and, where present, the running "Available balance" — the closest thing to a
free balance signal in India. They map to a bank account (kind='bank'), kept on
their own filter in the UI rather than mixed into card-spend totals.
"""

from __future__ import annotations

import re

from finmanage.spend.models import Direction

from ..base import EmailMessage, ParsedTxn
from ._common import detect_channel, extract_amount, extract_balance, extract_date

# The user's own account + what happened to it. Two shapes; whichever matches wins.
#   A: "Your A/c xxxx1111 is debited"        → last4=g1, verb=g2
#   B: "debited from your account ending 1111" → verb=g1, last4=g2
_ACCT_A = re.compile(r"your\s+a/?c\s+[x\s]*(\d{4})\s+is\s+(debited|credited)", re.IGNORECASE)
_ACCT_B = re.compile(
    r"\b(debited|credited)\s+(?:from|to)\s+your\s+account\s+ending\s+[x\s]*(\d{4})",
    re.IGNORECASE,
)
# The counterparty account, when the alert names one.
_COUNTERPARTY_RE = re.compile(
    r"(?:and\s+a/?c|credited\s+to\s+the\s+account\s+ending)\s+[x\s]*(\d{4})", re.IGNORECASE
)


class HdfcAccountParser:
    vendor = "hdfc"

    def matches(self, msg: EmailMessage) -> bool:
        sender = msg.from_addr.lower()
        if "hdfcbank" not in sender and "hdfc" not in sender:
            return False
        # Self-gating: only real A/c-movement alerts carry these exact phrasings,
        # and credit-card alerts ("Credit Card ending NNNN") never do.
        text = f"{msg.subject}\n{msg.body_text}"
        return _ACCT_A.search(text) is not None or _ACCT_B.search(text) is not None

    def parse(self, msg: EmailMessage) -> list[ParsedTxn]:
        text = f"{msg.subject}\n{msg.body_text}"
        amount = extract_amount(text)
        if amount is None:
            return []

        a = _ACCT_A.search(text)
        if a:
            last4, verb = a.group(1), a.group(2).lower()
        else:
            b = _ACCT_B.search(text)
            if b is None:
                return []
            verb, last4 = b.group(1).lower(), b.group(2)

        direction = Direction.DEBIT if verb == "debited" else Direction.CREDIT
        channel = detect_channel(text)

        cp_m = _COUNTERPARTY_RE.search(text)
        counterparty = cp_m.group(1) if cp_m else None
        merchant = _label(channel, direction, counterparty)

        return [
            ParsedTxn(
                amount=amount,
                direction=direction,
                merchant_raw=merchant,
                txn_at=extract_date(text, fallback=msg.received_at),
                last4=last4,
                channel=channel,
                running_balance=extract_balance(text),
                account_kind="bank",
            )
        ]


def _label(channel: str, direction: Direction, counterparty: str | None) -> str:
    """A readable row title for a transfer, e.g. "IMPS to ··2222" / "UPI debit"."""
    name = "Transfer" if channel == "transfer" else channel.upper()
    if counterparty:
        prep = "to" if direction == Direction.DEBIT else "from"
        return f"{name} {prep} ··{counterparty}"
    return f"{name} {'debit' if direction == Direction.DEBIT else 'credit'}"
