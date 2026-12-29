"""Golden test for the Bank of Baroda statement parser.

The page text mirrors the real BoB e-statement layout (running-balance ledger,
wrapped narration) with a redacted account number and synthetic transactions —
enough to exercise debit, credit, channel detection, and the balance-delta logic
that infers direction/amount without relying on column alignment.
"""

from __future__ import annotations

from decimal import Decimal

from finmanage.adapters.statement.base import StatementDoc
from finmanage.adapters.statement.parsers.bob import BobStatementParser
from finmanage.spend.models import Direction

# One page, mirroring the real reflow (interest row's narration wraps across lines).
PAGE = """
MR. ACCOUNT HOLDER
Statement of transactions in Savings Account 10000000009999 in INR for Aug 2026
ACCOUNT HOLDER SAVINGS ACCOUNT - 10000000009999
DATE NARRATION CHQ.NO. WITHDRAWAL (DR) DEPOSIT (CR) BALANCE
01-08-2026 Opening Balance 10000.00 Cr
05-08-2026 UPI/DR/123456/SWIGGY BANGALORE 500.00 9500.00 Cr
12-08-2026 NEFT/SALARY ACME CORP 50000.00 59500.00 Cr
20-08-2026 10000000009999:Int.Pd:01-05-2026 to
20-08-2026 120.00 59620.00 Cr
31-07-2026
31-08-2026 Closing Balance 59620.00 Cr
Summary of Term Deposits in INR as on Aug 31, 2026
"""


def _doc() -> StatementDoc:
    from datetime import datetime

    return StatementDoc(
        from_addr="Bank of Baroda <estatement@bankofbaroda.bank.in>",
        subject="Statement of your Account for the month of August 2026",
        pdf_bytes=b"",
        filename="stmt.pdf",
        message_id="m1",
        received_at=datetime(2026, 9, 1),
    )


def test_bob_parser_matches_sender() -> None:
    assert BobStatementParser().matches(_doc()) is True


def test_bob_parser_extracts_account_and_transactions() -> None:
    result = BobStatementParser().parse([PAGE])
    assert result.vendor == "bob"
    assert result.account_number == "10000000009999"
    assert result.last4 == "9999"
    assert result.account_kind == "bank"
    assert len(result.txns) == 3

    debit, salary, interest = result.txns

    # Balance delta drives amount + direction (no column reading).
    assert debit.direction == Direction.DEBIT
    assert debit.amount == Decimal("500.00")
    assert debit.channel == "upi"
    assert debit.running_balance == Decimal("9500.00")
    assert (debit.txn_at.month, debit.txn_at.day) == (8, 5)

    assert salary.direction == Direction.CREDIT
    assert salary.amount == Decimal("50000.00")
    assert salary.channel == "neft"

    # Wrapped-narration interest row: still captured, labelled, credit.
    assert interest.direction == Direction.CREDIT
    assert interest.amount == Decimal("120.00")
    assert interest.merchant_raw == "Interest paid"
    assert interest.running_balance == Decimal("59620.00")


def test_bob_parser_ignores_opening_and_closing_rows() -> None:
    result = BobStatementParser().parse([PAGE])
    # Opening/Closing balance lines must not become transactions.
    assert all("balance" not in t.merchant_raw.lower() for t in result.txns)
