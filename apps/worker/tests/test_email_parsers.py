"""Golden tests for the email-parser framework (Phase 3).

Fixtures are SYNTHETIC — representative of published Indian card-alert shapes, not
the user's real emails (which are needed to make the regexes production-accurate).
They prove the mechanism: sender/shape matching, amount/last4/date/merchant
extraction, dispatch, and clean handling of unmatched mail.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from finmanage.adapters.email.base import EmailMessage
from finmanage.adapters.email.parsers._common import (
    detect_channel,
    extract_amount,
    extract_balance,
    extract_date,
    extract_last4,
)
from finmanage.adapters.email.registry import parse_email
from finmanage.spend.models import Direction

RECEIVED = datetime(2026, 9, 13, 20, 15)


def msg(from_addr: str, subject: str, body: str, mid: str = "m1") -> EmailMessage:
    return EmailMessage(
        from_addr=from_addr, subject=subject, body_text=body, message_id=mid, received_at=RECEIVED
    )


# ── shared extraction helpers ───────────────────────────────────────────────


def test_extract_amount_handles_rs_inr_and_commas() -> None:
    assert extract_amount("Rs.449.00 spent") == Decimal("449.00")
    assert extract_amount("INR 320.00 at") == Decimal("320.00")
    assert extract_amount("Rs 2,400 was") == Decimal("2400")
    assert extract_amount("no amount here") is None


def test_extract_last4_variants() -> None:
    assert extract_last4("Card ending 1234 at") == "1234"
    assert extract_last4("Credit Card XX1234 has") == "1234"
    assert extract_last4("ending in 9876.") == "9876"
    assert extract_last4("**4321 used") == "4321"


def test_extract_date_falls_back_to_received_when_absent() -> None:
    assert extract_date("no date", fallback=RECEIVED).date() == RECEIVED.date()
    got = extract_date("on 10-09-2026 at", fallback=RECEIVED)
    assert (got.year, got.month, got.day) == (2026, 9, 10)
    got2 = extract_date("on 10-Sep-26 at", fallback=RECEIVED)
    assert (got2.year, got2.month, got2.day) == (2026, 9, 10)


def test_extract_date_handles_hdfc_dd_mon_comma_yyyy_with_time() -> None:
    # Real HDFC InstaAlerts shape: "on 20 Mar, 2026 at 19:45:46".
    got = extract_date("towards ZEPTO on 20 Mar, 2026 at 19:45:46.", fallback=RECEIVED)
    assert (got.year, got.month, got.day) == (2026, 3, 20)
    assert (got.hour, got.minute) == (19, 45)


def test_extract_balance_anchors_on_the_word_balance() -> None:
    from decimal import Decimal

    # Must return the balance, not the (earlier) transaction amount.
    txt = "debited for INR 2,000.00 ... Available balance is Rs.1,20,345.67 as on date."
    assert extract_balance(txt) == Decimal("120345.67")
    assert extract_balance("no balance mentioned here") is None


def test_detect_channel_from_mode_keywords() -> None:
    assert detect_channel("... (IMPS Ref No. 123)") == "imps"
    assert detect_channel("sent via UPI to merchant") == "upi"
    assert detect_channel("NEFT transfer processed") == "neft"
    assert detect_channel("ATM cash withdrawal") == "atm"
    assert detect_channel("A/c debited and A/c credited") == "transfer"


# ── HDFC ─────────────────────────────────────────────────────────────────────


def test_hdfc_alert_parses() -> None:
    vendor, txns = parse_email(
        msg(
            "alerts@hdfcbank.net",
            "You've spent on your HDFC Bank Card",
            "Rs.449.00 was spent on your HDFC Bank Credit Card ending 1234 at "
            "SWIGGY BANGALORE on 13-09-2026. Not you? Call us.",
        )
    )
    assert vendor == "hdfc"
    assert len(txns) == 1
    t = txns[0]
    assert t.amount == Decimal("449.00")
    assert t.direction == Direction.DEBIT
    assert t.last4 == "1234"
    assert "SWIGGY" in t.merchant_raw
    assert (t.txn_at.year, t.txn_at.month, t.txn_at.day) == (2026, 9, 13)


def test_hdfc_real_instaalert_debit_parses() -> None:
    # Shaped like an HDFC InstaAlert, with placeholder values. Subject carries amount + masked card;
    # body carries the full "debited ... towards MERCHANT on DD Mon, YYYY" sentence
    # (as tag-stripped HTML, hence the leading noise).
    vendor, txns = parse_email(
        msg(
            "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
            "Rs.500.00 debited via Credit Card **3333",
            "HDFC BANK   body { margin:0 }   Dear Customer, Greetings from HDFC Bank! "
            "Rs.500.00 is debited from your HDFC Bank Credit Card ending 3333 towards "
            "ZEPTO MARKETPLACE PRIV on 20 Mar, 2026 at 19:45:46. To know your available "
            "balance, log in to netbanking.",
        )
    )
    assert vendor == "hdfc"
    assert len(txns) == 1
    t = txns[0]
    assert t.amount == Decimal("500.00")
    assert t.direction == Direction.DEBIT
    assert t.last4 == "3333"
    assert t.merchant_raw == "ZEPTO MARKETPLACE PRIV"
    assert (t.txn_at.year, t.txn_at.month, t.txn_at.day) == (2026, 3, 20)
    assert (t.txn_at.hour, t.txn_at.minute) == (19, 45)


def test_hdfc_real_instaalert_credit_is_a_refund() -> None:
    # A "credited" alert (merchant reversal) must be a CREDIT so reconcile can
    # link it as a refund rather than double-counting spend.
    vendor, txns = parse_email(
        msg(
            "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
            "Rs.100.50 credited to Credit Card **3333",
            "Dear Customer, Rs.100.50 is credited to your HDFC Bank Credit Card ending "
            "3333 towards PYU*ZOMATO on 22 Mar, 2026 at 11:02:10.",
        )
    )
    assert vendor == "hdfc"
    assert len(txns) == 1
    assert txns[0].direction == Direction.CREDIT
    assert txns[0].amount == Decimal("100.50")


def test_hdfc_account_transfer_alert_is_a_bank_txn_not_card_spend() -> None:
    # HDFC A/c alerts come from the same domain and can mention "Debit Card" in a
    # marketing footer. They must be classified as a bank transfer (kind='bank',
    # channel != credit_card) — never mislabelled as credit-card spend.
    vendor, txns = parse_email(
        msg(
            "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
            "View: Account update for your HDFC Bank A/c",
            "Dear Customer, Your A/c xxxxxxxxxx1111 is debited for INR 1,00,000.00 on "
            "01-10-25 and A/c xxxxxxx2222 is credited. (IMPS Ref No. 100000000002). "
            "Available balance ... Use your Debit Card for offers.",
        )
    )
    assert vendor == "hdfc"
    assert len(txns) == 1
    assert txns[0].account_kind == "bank"
    assert txns[0].channel != "credit_card"


def test_hdfc_emandate_notice_without_merchant_is_skipped() -> None:
    # "Upcoming Auto payment" (future) and "paid via e-mandate" (duplicate of the
    # standard alert) both name the card but omit "towards MERCHANT on" — skip them.
    for body in (
        "Dear Customer, There is an upcoming E-mandate (Auto payment) of INR 199.00 "
        "for Google Play. Amount will be debited from your HDFC Bank Credit Card ending 3333.",
        "Dear Customer, Your Google Play bill, set up through E-mandate, has been "
        "successfully paid using your HDFC Bank Credit Card ending 3333.",
    ):
        vendor, txns = parse_email(
            msg("alerts@hdfcbank.net", "View: Account update for your HDFC Bank A/c", body)
        )
        assert vendor is None or txns == []


def test_hdfc_card_alert_tags_channel_credit_card() -> None:
    _, txns = parse_email(
        msg(
            "alerts@hdfcbank.net",
            "Rs.500.00 debited via Credit Card **3333",
            "Rs.500.00 is debited from your HDFC Bank Credit Card ending 3333 towards "
            "ZEPTO on 20 Mar, 2026 at 19:45:46.",
        )
    )
    assert txns[0].channel == "credit_card"
    assert txns[0].account_kind == "credit_card"


def test_hdfc_account_imps_debit_parses_as_bank_transfer() -> None:
    from decimal import Decimal

    vendor, txns = parse_email(
        msg(
            "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
            "View: Account update for your HDFC Bank A/c",
            "Dear Customer, Your A/c xxxxxxxxxx1111 is debited for INR 1,00,000.00 on "
            "01-10-25 and A/c xxxxxxx2222 is credited. (IMPS Ref No. 100000000002). "
            "Available balance is Rs.45,678.90.",
        )
    )
    assert vendor == "hdfc"
    assert len(txns) == 1
    t = txns[0]
    assert t.amount == Decimal("100000.00")
    assert t.direction == Direction.DEBIT
    assert t.last4 == "1111"  # the user's own account, not the counterparty
    assert t.channel == "imps"
    assert t.account_kind == "bank"
    assert t.running_balance == Decimal("45678.90")
    assert t.merchant_raw == "IMPS to ··2222"
    assert (t.txn_at.year, t.txn_at.month, t.txn_at.day) == (2025, 10, 1)


def test_hdfc_account_ending_shape_parses() -> None:
    from decimal import Decimal

    vendor, txns = parse_email(
        msg(
            "alerts@hdfcbank.net",
            "View: Account update for your HDFC Bank A/c",
            "INR 1,000.00 has been debited from your account ending xxxxxxxxxx1111 on "
            "18-12-25 and credited to the account ending xx1234.",
        )
    )
    assert vendor == "hdfc"
    t = txns[0]
    assert t.amount == Decimal("1000.00")
    assert t.direction == Direction.DEBIT
    assert t.last4 == "1111"
    assert t.account_kind == "bank"


def test_hdfc_marketing_mail_matches_sender_but_parses_nothing() -> None:
    # Same sender, no spend/amount — must return [] not crash.
    vendor, txns = parse_email(
        msg(
            "offers@hdfcbank.net",
            "Great offers on your card!",
            "Enjoy 10% off this festive season.",
        )
    )
    assert vendor is None or txns == []


# ── ICICI ────────────────────────────────────────────────────────────────────


def test_icici_real_alert_parses() -> None:
    # Shaped like an ICICI alert, with placeholder values. Merchant is after "Info:"; the "at" token
    # is the time; the body carries extra INR amounts (credit limits) that must NOT
    # be picked up as the transaction amount.
    vendor, txns = parse_email(
        msg(
            "credit_cards@icicibank.com",
            "Transaction alert for your ICICI Bank Credit Card",
            "ICICI Bank Online Dear Customer, Your ICICI Bank Credit Card XX4444 has "
            "been used for a transaction of INR 1,234.56 on Sep 21, 2025 at 09:21:18. "
            "Info: AMAZON PAY IN E COMMERCE. The Available Credit Limit on your card "
            "is INR 98,765.44 and Total Credit Limit is INR 1,00,000.00.",
        )
    )
    assert vendor == "icici"
    assert len(txns) == 1
    t = txns[0]
    assert t.amount == Decimal("1234.56")  # transaction amount, not a credit limit
    assert t.last4 == "4444"
    assert t.merchant_raw == "AMAZON PAY IN E COMMERCE"
    assert (t.txn_at.year, t.txn_at.month, t.txn_at.day) == (2025, 9, 21)
    assert (t.txn_at.hour, t.txn_at.minute) == (9, 21)


# ── dispatch ─────────────────────────────────────────────────────────────────


def test_unknown_sender_returns_no_vendor() -> None:
    vendor, txns = parse_email(
        msg("noreply@randomshop.com", "Receipt", "Thanks for your order of Rs.500.")
    )
    assert vendor is None
    assert txns == []
