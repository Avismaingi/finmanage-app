"""Golden test for the SBI e-statement parser.

Synthetic page text mirroring the real SBI ledger layout (running balance, "-"
column placeholders, a narration that wraps above its amounts) with a redacted
account. Exercises the balance-delta direction/amount logic and UPI/IMPS payee
extraction.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime
from decimal import Decimal

from finmanage.adapters.statement.base import StatementDoc
from finmanage.adapters.statement.parsers.sbi import SbiStatementParser
from finmanage.spend.models import Direction

PAGE = """
TRANSACTION DETAILS
SAVING ACCOUNT
XXXXXXX2222
Available Balance 30400.00
Date Transaction Reference Ref.No./Chq.No. Credit Debit Balance
Your Opening Balance on 01-12-25: 10000.00 null null null null
03-12-25 UPI/DR/100000000003/SWIGGY/HDFC/vpa@ok/Notif - - 500.00 9500.00
05-12-25 IMPS/100000000004/RE1-XX000-ACCOUNT H/IMPS tran - 20000.00 - 29500.00
UPI/CR/100000000005/TESTUSER/PUNB/0000000000/Sent
07-12-25 - 900.00 - 30400.00
Visithttps://sbi.co.in Customer CareNumber: 1800 1234 4 of 5
"""


def _doc() -> StatementDoc:
    return StatementDoc(
        from_addr="cbssbi.cas@alerts.sbi.co.in",
        subject="E-account statement for your SBI account(s).",
        pdf_bytes=b"",
        filename="sbi.pdf",
        message_id="m1",
        received_at=datetime(2026, 1, 1),
    )


def test_sbi_matches_sender_and_subject() -> None:
    assert SbiStatementParser().matches(_doc()) is True


def test_sbi_parses_ledger_via_balance_delta() -> None:
    res = SbiStatementParser().parse([PAGE])
    assert res.vendor == "sbi"
    assert res.last4 == "2222"  # account, not the customer id
    assert len(res.txns) == 3

    debit, imps_credit, wrapped = res.txns

    assert debit.direction == Direction.DEBIT
    assert debit.amount == Decimal("500.00")
    assert debit.channel == "upi"
    assert debit.merchant_raw == "SWIGGY"
    assert (debit.txn_at.month, debit.txn_at.day) == (12, 3)

    assert imps_credit.direction == Direction.CREDIT
    assert imps_credit.amount == Decimal("20000.00")
    assert imps_credit.channel == "imps"

    # The payee narration wrapped onto the line above the amounts — still captured.
    assert wrapped.direction == Direction.CREDIT
    assert wrapped.amount == Decimal("900.00")
    assert wrapped.merchant_raw == "TESTUSER"
    assert wrapped.running_balance == Decimal("30400.00")


def test_sbi_matches_the_new_bank_in_domain() -> None:
    """SBI moved from alerts.sbi.co.in to alerts.sbi.bank.in in Feb 2026."""
    doc = _doc()
    assert SbiStatementParser().matches(replace(doc, from_addr="cbssbi.cas@alerts.sbi.bank.in"))
    assert SbiStatementParser().matches(replace(doc, from_addr="cbssbi.cas@alerts.sbi.co.in"))
