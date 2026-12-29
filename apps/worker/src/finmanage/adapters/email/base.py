"""Email → transaction parsing surface (Phase 3).

Vendor-agnostic, like the broker adapters. A parser turns one bank's alert email
into ``ParsedTxn`` records; the persist layer resolves the card ``last4`` to a
FinManage account, wraps each as a ``RawTransaction``, and runs it through the
reconcile core (finmanage.spend.reconcile). Adding a bank = one new parser module
+ fixtures + a golden test, no core changes.

``ParsedTxn`` deliberately omits ``account_id`` — a parser only knows the card,
not which linked account it maps to. That mapping is the caller's job.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol, runtime_checkable

from finmanage.spend.models import Direction


@dataclass(frozen=True, slots=True)
class EmailMessage:
    """One fetched email, normalised. ``body_text`` is the plain-text body
    (HTML stripped upstream by the Gmail client)."""

    from_addr: str
    subject: str
    body_text: str
    message_id: str
    received_at: datetime


@dataclass(frozen=True, slots=True)
class ParsedTxn:
    amount: Decimal  # positive; direction carries the sign
    direction: Direction
    merchant_raw: str
    txn_at: datetime
    last4: str | None  # card/account ending — maps to a FinManage account downstream
    channel: str | None = None  # credit_card | upi | imps | neft | rtgs | pos | atm | transfer
    running_balance: Decimal | None = None  # "Available balance" scraped from the alert
    # Which kind of account this alert belongs to, so the caller auto-creates the
    # right one: a card alert → 'credit_card', a bank A/c alert → 'bank'.
    account_kind: str = "credit_card"


@runtime_checkable
class EmailParser(Protocol):
    vendor: str

    def matches(self, msg: EmailMessage) -> bool:
        """Cheap check: is this an alert this parser understands? (sender + shape)"""
        ...

    def parse(self, msg: EmailMessage) -> list[ParsedTxn]:
        """Extract transactions. Returns [] for a matched-but-unparseable email
        (e.g. a marketing mail from the same sender) rather than raising."""
        ...
