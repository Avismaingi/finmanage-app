"""Statement parsing surface — the PDF analogue of adapters/email/base.

A ``StatementParser`` turns one bank's decrypted e-statement (page texts) into
transactions. It reuses ``ParsedTxn`` (a parsed transaction is the same value
whether it came from an alert email or a statement line); the caller stamps
``source=statement`` when persisting, which the reconcile core treats as
authoritative.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Protocol, runtime_checkable

from finmanage.adapters.email.base import ParsedTxn


@dataclass(frozen=True, slots=True)
class StatementDoc:
    """One statement PDF as fetched from email, before decryption."""

    from_addr: str
    subject: str
    pdf_bytes: bytes
    filename: str
    message_id: str
    received_at: datetime


@dataclass(frozen=True, slots=True)
class ParsedStatement:
    """The result of parsing one statement: the account it belongs to, its rows, and
    (for credit cards) the billing summary — dues, due date, billing period."""

    vendor: str
    account_number: str | None
    account_kind: str  # 'bank' | 'credit_card'
    txns: list[ParsedTxn] = field(default_factory=list)
    period_start: date | None = None
    period_end: date | None = None
    total_due: Decimal | None = None
    min_due: Decimal | None = None
    due_date: date | None = None

    @property
    def last4(self) -> str | None:
        return self.account_number[-4:] if self.account_number else None

    @property
    def has_billing_summary(self) -> bool:
        return self.due_date is not None or self.total_due is not None


@runtime_checkable
class StatementParser(Protocol):
    vendor: str  # account vendor the parsed rows attach to (e.g. 'hdfc', 'icici')
    # Key the PDF password is stored under; defaults to `vendor` when unset. Lets a
    # bank have several statements (savings vs credit card) with separate passwords
    # while its rows still attach to the same account vendor.
    secret_key: str

    def matches(self, doc: StatementDoc) -> bool:
        """Cheap check on sender/subject: is this a statement this parser handles?"""
        ...

    def parse(self, pages: list[str]) -> ParsedStatement:
        """Parse the decrypted page texts into a ParsedStatement."""
        ...
