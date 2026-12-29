"""Value types for spend ingestion + reconciliation (Phase 3).

Pure data — no DB, no Gmail. The reconciliation logic in reconcile.py operates
entirely on these, so it's testable in isolation (see tests/test_reconcile.py).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum


class TxnSource(StrEnum):
    EMAIL_ALERT = (
        "email_alert"  # real-time card/bank alert — provisional until a statement confirms
    )
    STATEMENT = "statement"  # monthly statement line — authoritative
    MANUAL = "manual"  # user-entered — treated as confirmed


class Direction(StrEnum):
    DEBIT = "debit"
    CREDIT = "credit"


class Confidence(StrEnum):
    PROVISIONAL = "provisional"
    CONFIRMED = "confirmed"


@dataclass(frozen=True, slots=True)
class RawTransaction:
    """A transaction as parsed from one source, before it's reconciled/persisted."""

    account_id: str
    amount: Decimal  # always positive; direction carries the sign
    direction: Direction
    merchant_raw: str
    txn_at: datetime
    source: TxnSource
    last4: str | None = None  # card last 4 digits, when the source exposes them
    source_ref: str | None = None  # gmail message_id / statement page — literal-dup guard
    channel: str | None = None  # credit_card | upi | imps | neft | rtgs | pos | atm | transfer
    running_balance: Decimal | None = None  # "Available balance" as-of this txn, when present


@dataclass(frozen=True, slots=True)
class ExistingTransaction:
    """The subset of a stored transactions row the reconciler needs to decide."""

    id: str
    amount: Decimal
    direction: Direction
    merchant_key: str
    txn_at: datetime
    source: TxnSource
    confidence: Confidence
    last4: str | None = None
    source_ref: str | None = None
    # The account balance after this row, when the source carried one. Two rows
    # that leave the account at the same balance on the same day for the same
    # amount are the same movement described twice — see `is_balance_duplicate`.
    running_balance: Decimal | None = None
