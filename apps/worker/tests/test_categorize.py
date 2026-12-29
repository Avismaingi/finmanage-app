"""Categoriser rules — tuned to the real merchant strings the parsers emit."""

from __future__ import annotations

from finmanage.spend.categorize import categorize


def test_card_merchants_map_to_categories() -> None:
    assert categorize("ZOMATO", "credit_card") == "Food & Dining"
    assert categorize("PYU*ZOMATO", "credit_card") == "Food & Dining"
    assert categorize("BLINKIT", "credit_card") == "Groceries"
    assert categorize("AMAZON PAY IN GROCERY", "credit_card") == "Groceries"
    assert categorize("UBER INDIA SYSTE PVT L", "credit_card") == "Transport"
    assert categorize("AMAZON PAY IN E COMMERCE", "credit_card") == "Shopping"
    assert categorize("am.Nord*VPNcom", "credit_card") == "Subscriptions"
    assert categorize("GOOGLEPLAY", "credit_card") == "Subscriptions"


def test_unknown_card_merchant_is_uncategorised() -> None:
    assert categorize("SOME RANDOM SHOP", "credit_card") == "Uncategorised"


def test_bank_movements_categorise_by_nature_then_merchant() -> None:
    # Interest/fees first; a P2P transfer stays a transfer …
    assert categorize("IMPS to ··2222", "imps") == "Transfers"
    assert categorize("TESTUSER", "upi") == "Transfers"
    assert categorize("Interest paid", "transfer") == "Interest"
    assert categorize("DCARDFEE/0000/ANNUALFEE JUL26JUN27", "transfer") == "Fees & Charges"
    assert categorize("SMS Charges for OCT 25", "transfer") == "Fees & Charges"
    # … but a real merchant paid by UPI is spend, categorised by merchant.
    assert categorize("SWIGGY", "upi") == "Food & Dining"
    assert categorize("BLINKIT", "upi") == "Groceries"


# ── golden cases ──────────────────────────────────────────────────────────
# Merchant strings in the shapes Indian banks send. Each one was miscategorised
# at some point, so they are the ones worth pinning.


def test_cred_is_a_card_payment_not_a_subscription() -> None:
    """CRED pays credit-card bills; it is money moving, not a purchase.

    "cred" living in the Subscriptions keywords once made this most of
    everything the app called a subscription.
    """
    assert categorize("CRED Club", "upi") == "Transfers"
    assert categorize("CRED", "upi") == "Transfers"
    assert categorize("DREAMPLUG TECHNOLOGIBANGALORE", "credit_card") == "Transfers"


def test_bare_cred_does_not_swallow_interest_credit() -> None:
    """The old bare "cred" keyword also matched "INTEREST CREDIT"."""
    assert categorize("INTEREST CREDIT", "transfer") == "Interest"


def test_fee_does_not_match_inside_coffee() -> None:
    """Bank narration is tested before merchants, so "fee" inside "coffee" filed
    every UPI coffee payment as Fees & Charges."""
    assert categorize("COFFEE DAY", "upi") == "Food & Dining"
    assert categorize("Third Wave Coffee", "upi") == "Food & Dining"
    assert categorize("SMS Charges for OCT 25", "transfer") == "Fees & Charges"


def test_glued_city_and_emi_prefix_still_categorise() -> None:
    """Banks glue the city on and prefix instalments with EMI; matching the
    normalised key rescues both."""
    assert categorize("GLENS BAKEHOUSEBANGALORE", "credit_card") == "Food & Dining"
    assert categorize("TATA STARBUCKS PRIVATEBANGALORE", "credit_card") == "Food & Dining"
    assert categorize("CORNER HOUSEBANGALORE", "credit_card") == "Food & Dining"
    assert categorize("EMI MOKOBARA LIFESTYLE PRIVBANGALORE", "credit_card") == "Shopping"
    assert categorize("EMI PAY*WWW RENTOMOJO COMBANGALORE", "credit_card") == "Shopping"


def test_travel_and_entertainment_are_their_own_categories() -> None:
    assert categorize("WWW AIRINDIA IN,BARODA AIRLINES", "credit_card") == "Travel"
    assert categorize("AIRINDIAWEB INR,BARODA AIRLINES", "credit_card") == "Travel"
    assert categorize("PVR LIMITEDBANGALORE", "credit_card") == "Entertainment"
    assert categorize("EMI STEAMGAMES.COM 4259522BELLEVUE", "credit_card") == "Entertainment"
    assert categorize("PADDLE.NET* GEOGUESSRLondon", "credit_card") == "Entertainment"


def test_zomatos_legal_entity_is_still_food() -> None:
    """Statements name the parent company, alerts name the brand."""
    assert categorize("ETERNAL LIMITEDGURGAON", "credit_card") == "Food & Dining"
    assert categorize("ZOMATONEW DELHI", "credit_card") == "Food & Dining"


def test_health_care_spelled_as_two_words() -> None:
    assert categorize("SUNRISE HEALTH CARE", "credit_card") == "Health"


def test_gas_utility_does_not_catch_a_gastropub() -> None:
    assert categorize("THE GASTROPUB", "credit_card") != "Bills & Utilities"
    assert categorize("INDANE GAS AGENCY", "upi") == "Bills & Utilities"
