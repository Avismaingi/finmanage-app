"""Golden tests for the credit-card + HDFC combined statement parsers.

Synthetic snippets modelled on the real (decrypted) layouts — dues/due date/period
extraction, CR-vs-debit direction, and the HDFC savings ledger's after-the-amount
narration wrap.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from finmanage.adapters.statement.base import StatementDoc
from finmanage.adapters.statement.parsers.axis_cc import AxisCardStatementParser
from finmanage.adapters.statement.parsers.hdfc_cc import HdfcCardStatementParser
from finmanage.adapters.statement.parsers.hdfc_savings import HdfcSavingsStatementParser
from finmanage.adapters.statement.parsers.icici_cc import IciciCardStatementParser
from finmanage.spend.models import Direction


def _doc(from_addr: str, subject: str) -> StatementDoc:
    return StatementDoc(
        from_addr=from_addr,
        subject=subject,
        pdf_bytes=b"",
        filename="s.pdf",
        message_id="m",
        received_at=datetime(2026, 9, 1),
    )


ICICI_CC = """
MR Account Holder
SSTTAATTEEMMEENNTT DDAATTEE
March 12, 2026
PPAAYYMMEENNTT DDUUEE DDAATTEE
March 30, 2026
STATEMENT SUMMARY
Total Amount due
`500.00
Minimum Amount due
`100.00
1234XXXXXXXX4444
16/02/2026 10000000001 BBPS Payment received 0 1,500.00 CR
05/03/2026 10000000002 AMAZON MUMBAI IN 0 250.00
Statement period : February 13, 2026 to March 12, 2026
"""


def test_icici_cc_statement() -> None:
    p = IciciCardStatementParser()
    assert p.matches(
        _doc("credit_cards@icicibank.com", "Amazon Pay ICICI Bank Credit Card Statement")
    )
    r = p.parse([ICICI_CC])
    assert r.last4 == "4444"
    assert r.total_due == Decimal("500.00")
    assert r.min_due == Decimal("100.00")
    assert r.due_date == date(2026, 3, 30)
    assert r.period_start == date(2026, 2, 13)
    assert r.period_end == date(2026, 3, 12)
    assert len(r.txns) == 2
    credit, debit = r.txns
    assert credit.direction == Direction.CREDIT and credit.amount == Decimal("1500.00")
    assert debit.direction == Direction.DEBIT and debit.amount == Decimal("250.00")
    assert "AMAZON" in debit.merchant_raw


HDFC_CC = """
Regalia Gold Credit Card Statement
ACCOUNT HOLDER Credit Card No. 123456XXXXXX3333
Statement Date 13 Aug, 2026
Billing Period 14 Jul, 2026 - 13 Aug, 2026
C20,000.00
C15,000.00 C15,000.00 + C20,000.00 + C0.00 =
MINIMUM DUE DUE DATE
C1,000.00 02 Sep, 2026
Domestic Transactions
13/07/2026| 21:52 ZOMATOGURGAON + 5 C 250.00 l
26/07/2026| 10:48 BPPY CC PAYMENT DP01 + C 15,000.00 l
"""


def test_hdfc_cc_statement() -> None:
    p = HdfcCardStatementParser()
    assert p.matches(
        _doc("Emailstatements.cards@hdfcbank.net", "Regalia Gold Credit Card Statement")
    )
    r = p.parse([HDFC_CC])
    assert r.last4 == "3333"
    assert r.total_due == Decimal("20000.00")
    assert r.min_due == Decimal("1000.00")
    assert r.due_date == date(2026, 9, 2)
    assert r.period_start == date(2026, 7, 14)
    assert r.period_end == date(2026, 8, 13)
    assert len(r.txns) == 2
    spend, payment = r.txns
    assert spend.direction == Direction.DEBIT and spend.amount == Decimal("250.00")
    assert payment.direction == Direction.CREDIT and payment.amount == Decimal("15000.00")


HDFC_SAV = """
Account Number : 00000000001111
Opening Balance : 10000.00
Txn Date Narration Withdrawals Deposits Closing Balance
02/08/2026 IMPS-100000000001-Test Payee 1,000.00 0.00 9000.00
Payee-SBIN-xxxxxxx2222-IMPS
transactionValue Dt 02/08/2026 Ref
28/08/2026 FT-ACMESALARY 0.00 5,000.00 14000.00
SUMMARY
"""


def test_hdfc_savings_statement() -> None:
    p = HdfcSavingsStatementParser()
    assert p.matches(_doc("hdfcbank", "HDFC Bank Combined Email Statement for August-2026"))
    r = p.parse([HDFC_SAV])
    assert r.last4 == "1111"
    assert r.account_kind == "bank"
    assert len(r.txns) == 2
    out, salary = r.txns
    assert out.direction == Direction.DEBIT and out.amount == Decimal("1000.00")
    assert out.channel == "imps"
    assert salary.direction == Direction.CREDIT and salary.amount == Decimal("5000.00")
    assert salary.merchant_raw == "Salary"


AXIS_CC = """
PAYMENT SUMMARY
Total Payment Due Minimum Payment Due Statement Period Payment Due Date Statement Generation Date
5,500.00 500.00 24/12/2025 - 22/01/2026 11/02/2026 22/01/2026
Credit Card Number 123456******5555
DATE TRANSACTION DETAILS MERCHANT CATEGORY AMOUNT (Rs.)
28/12/2025 AIRINDIAWEB INR,BARODA AIRLINES 5,000.00
05/01/2026 PAYMENT RECEIVED 500.00 Cr
**** End of Statement ****
"""


def test_axis_cc_statement() -> None:
    p = AxisCardStatementParser()
    assert p.matches(_doc("cc.statements@axisbank.com", "Axis Bank Vistara Card Statement"))
    r = p.parse([AXIS_CC])
    assert r.last4 == "5555"
    assert r.total_due == Decimal("5500.00")
    assert r.min_due == Decimal("500.00")
    assert r.due_date == date(2026, 2, 11)
    assert r.period_start == date(2025, 12, 24)
    assert r.period_end == date(2026, 1, 22)
    assert len(r.txns) == 2
    spend, payment = r.txns
    assert spend.direction == Direction.DEBIT and spend.amount == Decimal("5000.00")
    assert payment.direction == Direction.CREDIT and payment.amount == Decimal("500.00")


def test_parsers_match_the_new_bank_in_domains() -> None:
    """Indian banks moved their statement mail to `.bank.in` during 2026.

    Every sender gate must key off the bank NAME, never a TLD. Pinning the old
    domain ("axisbank", "icicibank") made `matches()` return False the month the
    bank switched, so the statements were fetched, silently skipped, and the
    accounts froze in the UI with no error anywhere.
    """
    assert AxisCardStatementParser().matches(
        _doc("cc.statements@axis.bank.in", "Axis Bank Vistara Card Statement")
    )
    assert AxisCardStatementParser().matches(
        _doc("cc.statements@axisbank.com", "Axis Bank Vistara Card Statement")
    )
    assert IciciCardStatementParser().matches(
        _doc("credit_cards@icici.bank.in", "Amazon Pay ICICI Bank Credit Card Statement")
    )
    assert IciciCardStatementParser().matches(
        _doc("credit_cards@icicibank.com", "Amazon Pay ICICI Bank Credit Card Statement")
    )
    assert HdfcCardStatementParser().matches(
        _doc("emailstatements.cards@hdfcbank.bank.in", "HDFC Bank Credit Card Statement")
    )


AXIS_WITH_DUE = """
PAYMENT SUMMARY
Total Payment Due Minimum Payment Due Statement Period Payment Due Date Statement Generation Date
1,200.00 Dr 100.00 Dr 24/07/2025 - 22/08/2025 11/09/2025 22/08/2025
Credit Card Number 123456******5555
13/08/2025 WWW SWIGGY IN,BANGALORE DEPT STORES 1,200.00
"""


def test_axis_summary_parses_amounts_carrying_a_dr_suffix() -> None:
    """Axis appends Dr/Cr to both figures whenever they are non-zero.

    The original pattern required whitespace straight after the amount, so it
    matched only the zero-due months. Every statement that actually owed money
    parsed to total_due=None and never produced a card_statements row — the card
    read as permanently paid off.
    """
    r = AxisCardStatementParser().parse([AXIS_WITH_DUE])
    assert r.total_due == Decimal("1200.00")
    assert r.min_due == Decimal("100.00")
    assert r.period_start == date(2025, 7, 24)
    assert r.period_end == date(2025, 8, 22)
    assert r.due_date == date(2025, 9, 11)
