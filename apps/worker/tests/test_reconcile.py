"""Adversarial suite for the reconciliation core (IMPLEMENTATION_PLAN.md §5.3).

The scenarios that silently double-count or drop spend if the logic is wrong:
alert→statement upgrade, ±2-day auth/settlement drift, exact re-ingestion,
same-merchant-same-day-different-amount staying distinct, refund linking, and
alert-only staying provisional. All pure — no DB, no Gmail.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime
from decimal import Decimal

from finmanage.spend.models import (
    Confidence,
    Direction,
    ExistingTransaction,
    RawTransaction,
    TxnSource,
)
from finmanage.spend.reconcile import (
    dedupe_hash,
    is_balance_duplicate,
    match_key,
    merchant_key,
    merchant_matches,
    reconcile,
)

ACC = "acc-1"


def alert(
    amount: str, day: int, merchant: str = "Swiggy", last4: str = "1234", ref: str | None = None
) -> RawTransaction:
    return RawTransaction(
        account_id=ACC,
        amount=Decimal(amount),
        direction=Direction.DEBIT,
        merchant_raw=merchant,
        txn_at=datetime(2026, 9, day, 12, 0),
        source=TxnSource.EMAIL_ALERT,
        last4=last4,
        source_ref=ref,
    )


def statement(
    amount: str, day: int, merchant: str = "Swiggy", last4: str = "1234", ref: str | None = None
) -> RawTransaction:
    return RawTransaction(
        account_id=ACC,
        amount=Decimal(amount),
        direction=Direction.DEBIT,
        merchant_raw=merchant,
        txn_at=datetime(2026, 9, day, 0, 0),
        source=TxnSource.STATEMENT,
        last4=last4,
        source_ref=ref,
    )


def existing(
    amount: str,
    day: int,
    *,
    source: TxnSource,
    confidence: Confidence,
    merchant: str = "swiggy",
    last4: str = "1234",
    direction: Direction = Direction.DEBIT,
    ref: str | None = None,
    id_: str = "row-1",
) -> ExistingTransaction:
    return ExistingTransaction(
        id=id_,
        amount=Decimal(amount),
        direction=direction,
        merchant_key=merchant,
        txn_at=datetime(2026, 9, day, 0, 0),
        source=source,
        confidence=confidence,
        last4=last4,
        source_ref=ref,
    )


# ── merchant_key normalisation ──────────────────────────────────────────────


def test_merchant_key_strips_city_and_punctuation() -> None:
    assert merchant_key("AMAZON RETAIL BLR") == "amazonretail"
    assert merchant_key("SWIGGY*ORDER BLR") == "swiggyorder"
    assert merchant_key("UBER *TRIP") == "ubertrip"


def test_merchant_key_collapses_glued_city_variants() -> None:
    """The alert says "ZOMATO"; the statement says "ZOMATOGURGAON" or
    "ZOMATONEW DELHI" — the boundary falls inside the city name. All three must
    reduce to one key or every charge lands twice."""
    assert merchant_key("ZOMATO") == "zomato"
    assert merchant_key("ZOMATOGURGAON") == "zomato"
    assert merchant_key("ZOMATONEW DELHI") == "zomato"
    assert merchant_key("ZOMATO NEW DELHI") == "zomato"
    assert merchant_key("BlinkitBANGALORE") == "blinkit"


def test_merchant_key_keeps_distinct_merchants_apart() -> None:
    """Squashing must not over-merge — these are different businesses."""
    assert merchant_key("SWIGGY INSTAMART") != merchant_key("SWIGGY")
    assert merchant_key("ZOMATO") != merchant_key("ZOMATOPAY")


def test_merchant_key_drops_reference_digits_but_keeps_short_numbers() -> None:
    assert merchant_key("BESCOM BILLPAY 998877") == "bescombillpay"
    assert merchant_key("SHELL P5 STATION") == "shellp5station"  # short token survives


def test_merchant_key_never_empty() -> None:
    assert merchant_key("BLR IN") != ""  # all-noise input falls back, not blank


# ── hashing ────────────────────────────────────────────────────────────────


def test_dedupe_hash_is_date_sensitive_match_key_is_not() -> None:
    mk = merchant_key("Swiggy")
    d1 = dedupe_hash(ACC, Decimal("449.00"), "1234", "2026-09-10", mk)
    d2 = dedupe_hash(ACC, Decimal("449.00"), "1234", "2026-09-11", mk)
    assert d1 != d2, "dedupe hash must distinguish dates (literal-dup guard)"

    m1 = match_key(ACC, Decimal("449.00"), "1234", mk)
    m2 = match_key(ACC, Decimal("449.00"), "1234", mk)
    assert m1 == m2, "match key must be date-free so an alert pairs to its statement"


def test_amount_is_quantised_so_449_and_449_00_collide() -> None:
    mk = merchant_key("Swiggy")
    assert match_key(ACC, Decimal("449"), "1234", mk) == match_key(
        ACC, Decimal("449.00"), "1234", mk
    )


# ── reconciliation decisions ────────────────────────────────────────────────


def test_alert_with_no_history_is_provisional() -> None:
    d = reconcile(alert("449", 10))
    assert d.action == "insert_provisional"


def test_statement_with_no_alert_is_confirmed() -> None:
    d = reconcile(statement("449", 10))
    assert d.action == "insert_confirmed"


def test_statement_upgrades_a_matching_provisional_alert() -> None:
    prior = existing("449", 10, source=TxnSource.EMAIL_ALERT, confidence=Confidence.PROVISIONAL)
    d = reconcile(statement("449", 10), candidates=(prior,))
    assert d.action == "upgrade"
    assert d.target_id == "row-1"


def test_statement_upgrades_alert_two_days_late_auth_vs_settlement() -> None:
    # alert fired on the 10th (auth), statement records the 12th (settlement)
    prior = existing("449", 10, source=TxnSource.EMAIL_ALERT, confidence=Confidence.PROVISIONAL)
    d = reconcile(statement("449", 12), candidates=(prior,))
    assert d.action == "upgrade", "±2-day drift must still pair alert to statement"


def test_statement_does_not_match_alert_three_days_apart() -> None:
    prior = existing("449", 10, source=TxnSource.EMAIL_ALERT, confidence=Confidence.PROVISIONAL)
    d = reconcile(statement("449", 13), candidates=(prior,))
    assert d.action == "insert_confirmed", "beyond the window, treat as a separate charge"


def test_duplicate_statement_line_is_not_reinserted() -> None:
    prior = existing("449", 10, source=TxnSource.STATEMENT, confidence=Confidence.CONFIRMED)
    d = reconcile(statement("449", 10), candidates=(prior,))
    assert d.action == "duplicate"


def test_same_source_ref_is_a_literal_duplicate() -> None:
    prior = existing(
        "449", 10, source=TxnSource.EMAIL_ALERT, confidence=Confidence.PROVISIONAL, ref="msg-42"
    )
    d = reconcile(alert("449", 10, ref="msg-42"), candidates=(prior,))
    assert d.action == "duplicate"
    assert d.target_id == "row-1"


def test_second_alert_same_period_is_not_double_counted() -> None:
    prior = existing("449", 10, source=TxnSource.EMAIL_ALERT, confidence=Confidence.PROVISIONAL)
    d = reconcile(alert("449", 11), candidates=(prior,))
    assert d.action == "duplicate"


def test_same_merchant_same_day_different_amount_stays_distinct() -> None:
    # Two genuine Swiggy orders the same day — different amounts => different match_key,
    # so the caller would pass NO candidates for the second. It must insert, not merge.
    d = reconcile(alert("449", 10))  # first
    assert d.action == "insert_provisional"
    d2 = reconcile(alert("512", 10))  # second, different amount, no shared-key candidates
    assert d2.action == "insert_provisional"


def test_refund_links_to_prior_debit_within_30_days() -> None:
    debit = existing(
        "449",
        10,
        source=TxnSource.STATEMENT,
        confidence=Confidence.CONFIRMED,
        direction=Direction.DEBIT,
    )
    refund = RawTransaction(
        account_id=ACC,
        amount=Decimal("449"),
        direction=Direction.CREDIT,
        merchant_raw="Swiggy",
        txn_at=datetime(2026, 9, 25, 12, 0),
        source=TxnSource.EMAIL_ALERT,
        last4="1234",
    )
    d = reconcile(refund, refund_candidates=(debit,))
    assert d.action == "link_refund"
    assert d.target_id == "row-1"


def test_refund_beyond_30_days_does_not_link() -> None:
    debit = existing(
        "449",
        1,
        source=TxnSource.STATEMENT,
        confidence=Confidence.CONFIRMED,
        direction=Direction.DEBIT,
    )
    refund = RawTransaction(
        account_id=ACC,
        amount=Decimal("449"),
        direction=Direction.CREDIT,
        merchant_raw="Swiggy",
        txn_at=datetime(2026, 10, 5, 12, 0),  # >30 days after Sep 1
        source=TxnSource.EMAIL_ALERT,
        last4="1234",
    )
    d = reconcile(refund, refund_candidates=(debit,))
    assert d.action == "insert_provisional", "a stale credit is its own line, not a reversal"


def test_manual_entry_is_confirmed_immediately() -> None:
    manual = RawTransaction(
        account_id=ACC,
        amount=Decimal("100"),
        direction=Direction.DEBIT,
        merchant_raw="Cash",
        txn_at=datetime(2026, 9, 10, 12, 0),
        source=TxnSource.MANUAL,
    )
    assert reconcile(manual).action == "insert_confirmed"


# ── merchant_matches / is_balance_duplicate ─────────────────────────────────


def test_merchant_matches_tolerates_statement_truncation() -> None:
    """The statement clips the merchant to a fixed width before appending the city.

    "AMAZON PAY IN E COMMERC BANGALORE" and the alert's "AMAZON PAY IN E COMMERCE"
    differ by the final character; equality left every such pair duplicated.
    """
    a = merchant_key("AMAZON PAY IN E COMMERCE")
    b = merchant_key("AMAZON PAY IN E COMMERC BANGALORE")
    assert a != b
    assert merchant_matches(a, b)
    assert merchant_matches(b, a)  # order-independent


def test_merchant_matches_tolerates_a_trailing_qualifier() -> None:
    assert merchant_matches(
        merchant_key("am.Nord*VPNcom"), merchant_key("EMI am.Nord*VPNcomLondon")
    )


def test_merchant_matches_refuses_a_short_prefix() -> None:
    """A short shared prefix is not identity — "amazon" must not swallow the rest."""
    assert not merchant_matches("amazon", "amazonfresh")
    assert not merchant_matches(merchant_key("ZOMATO"), merchant_key("ZOMATOPAY"))


def test_merchant_matches_when_truncation_lands_mid_city() -> None:
    """The statement clip can glue a city fragment onto an otherwise-noise word.

    "PTM*ZOMATO LIMITED" drops ltd/limited as noise and reduces to "ptmzomato";
    the statement's "PTM*ZOMATO LIMITEDNEW DELH" keeps the glued "limitednew".
    The prefix is genuine but short, which is why the floor is eight and not twelve.
    """
    assert merchant_matches(
        merchant_key("PTM*ZOMATO LIMITED"), merchant_key("PTM*ZOMATO LIMITEDNEW DELH")
    )


def test_balance_duplicate_pairs_rows_sharing_a_closing_balance() -> None:
    """Two Rs 1L debits on one day cannot both leave the account at one balance.

    The alert says "IMPS to ..2222" and the statement names the payee, so nothing
    textual pairs them — the balance does.
    """
    prior = existing(
        "100000.00",
        3,
        source=TxnSource.STATEMENT,
        confidence=Confidence.CONFIRMED,
        merchant="accountholder",
        last4=None,
    )
    prior = replace(prior, running_balance=Decimal("50000.00"))
    new = replace(
        alert("100000.00", 3, merchant="IMPS to xx2222", last4=None),
        running_balance=Decimal("50000.00"),
    )
    assert is_balance_duplicate(new, (prior,)) is prior


def test_balance_duplicate_ignores_rows_with_different_balances() -> None:
    """Two genuine same-amount debits leave different balances — keep both."""
    prior = existing(
        "55.00",
        3,
        source=TxnSource.STATEMENT,
        confidence=Confidence.CONFIRMED,
        merchant="cornershop",
        last4=None,
    )
    prior = replace(prior, running_balance=Decimal("1000.00"))
    new = replace(
        alert("55.00", 3, merchant="Foodbook", last4=None),
        running_balance=Decimal("900.00"),
    )
    assert is_balance_duplicate(new, (prior,)) is None


def test_balance_duplicate_needs_a_balance_on_both_sides() -> None:
    """A card row carries no balance; absence must never imply a match."""
    prior = existing("55.00", 3, source=TxnSource.STATEMENT, confidence=Confidence.CONFIRMED)
    assert is_balance_duplicate(alert("55.00", 3), (prior,)) is None
