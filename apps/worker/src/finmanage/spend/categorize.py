"""Rules-based transaction categorisation (P3-6).

A pure function: (merchant, channel) → category name. Deliberately conservative —
it returns "Uncategorised" rather than guess, so a wrong category never hides
spend in the wrong bucket. Keyword rules are tuned to the merchant strings Indian
card/bank alerts actually emit (see the golden tests). User overrides and learned
rules (merchant_rules table) layer on top of this later.
"""

from __future__ import annotations

import re

from .reconcile import merchant_key

# Canonical category names — these become system categories in the DB.
UNCATEGORISED = "Uncategorised"
TRANSFERS = "Transfers"
INTEREST = "Interest"
FEES = "Fees & Charges"

# Card-spend keyword rules, tried in order; first hit wins. Keys are lowercase
# substrings matched against the (lowercased) merchant string.
_MERCHANT_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    # FIRST, before anything else can claim them: bill-payment apps. Paying a
    # credit-card bill through CRED is money moving between your own accounts, not
    # a purchase. Filed under Subscriptions (because "cred" sat in that list) it
    # swamped everything else the app called a subscription, and was the
    # largest single distortion in the spend figures.
    #
    # Note the keywords are "credclub"/"cred club", never bare "cred": that
    # substring also sits inside "INTEREST CREDIT".
    (("credclub", "cred club", "dreamplug", "billdesk", "bbps"), TRANSFERS),
    (
        (
            "zomato",
            "eternal limited",
            "eternallimited",
            "swiggy",
            "eatclub",
            "cuisi",
            "restaurant",
            "cafe",
            "coffee",
            "como agua",
            "food ser",
            "compass",
            "hospitality",
            "canteen",
            "mess",
            "kitchen",
            "bakery",
            "bakehouse",
            "dhaba",
            "food",
            "gourmet",
            "bistro",
            "eatery",
            "pizza",
            "biryani",
            "starbucks",
            "cornerhouse",
            "corner house",
            "barbeque",
            "chaayos",
            "haldiram",
        ),
        "Food & Dining",
    ),
    (
        (
            "blinkit",
            "blink commerce",
            "zepto",
            "bigbasket",
            "dmart",
            "grocery",
            "instamart",
            "grofers",
        ),
        "Groceries",
    ),
    (("salon", "spa", "barber", "grooming"), "Personal Care"),
    (("uber", "ola ", "olacabs", "rapido", "irctc", "redbus", "metro", "namma yatri"), "Transport"),
    (
        (
            "amazon",
            "flipkart",
            "myntra",
            "ajio",
            "meesho",
            "nykaa",
            "retail",
            "mokobara",
            "rentomojo",
            "decathlon",
            "ikea",
            "croma",
            "reliancedigital",
        ),
        "Shopping",
    ),
    (
        (
            "netflix",
            "spotify",
            "youtube",
            "googleplay",
            "google play",
            "hotstar",
            "nord",
            "vpn",
            "subscription",
            "icloud",
            "adobe",
            "notion",
            "openai",
            "chatgpt",
        ),
        "Subscriptions",
    ),
    # Note: no "paddle.net" or "razorpay" here. Those are payment processors, not
    # products — they say nothing about what was bought, and matching them would
    # file a game, a course and a SaaS renewal under one meaningless heading. The
    # product name in the rest of the string is what decides.
    # Cinemas, games and ticketing — neither a subscription nor shopping, and
    # lumping them into either made both categories mean less.
    (
        (
            "pvr",
            "inox",
            "cinepolis",
            "bookmyshow",
            "steamgames",
            "steampowered",
            "playstation",
            "nintendo",
            "geoguessr",
        ),
        "Entertainment",
    ),
    # Air, rail and hotels: a flight is not a commute, and Transport is where the
    # daily-spend reader looks for cabs.
    # "goindigo"/"interglobe", never bare "indigo": that is also a person's name and
    # a well-known restaurant, and a ₹500 UPI payment to "INDIGO A" is far more
    # likely to be either than a flight.
    (
        (
            "airindia",
            "air india",
            "goindigo",
            "interglobe",
            "akasa",
            "vistara",
            "spicejet",
            "makemytrip",
            "goibibo",
            "cleartrip",
            "ixigo",
            "yatra",
            "oyo",
            "airbnb",
            "marriott",
            "taj hotel",
        ),
        "Travel",
    ),
    # "gas" only as part of a gas *utility*: bare "gas" sits inside "gastropub".
    (
        (
            "electricity",
            "bescom",
            "recharge",
            "airtel",
            "jio",
            "vodafone",
            "indane",
            "gas agency",
            "hp gas",
            "water",
            "broadband",
            "bill",
        ),
        "Bills & Utilities",
    ),
    (
        (
            "pharmacy",
            "hospital",
            "clinic",
            "apollo",
            "pharmeasy",
            "1mg",
            "cult",
            "medical",
            "health care",
            "healthcare",
            "diagnostic",
            "dental",
            "practo",
        ),
        "Health",
    ),
)

# Non-card (bank-account) narration keywords.
#
# Matched on WORD BOUNDARIES, not as substrings. These are short generic words and
# plain containment misfires badly: "fee" is inside "coffee", so every UPI payment
# to a coffee shop was filed as Fees & Charges — and because fees are tested before
# merchants, the Food rule never got a chance. "gst" sits inside plenty of names too.
_BANK_INTEREST = ("int.pd", "int pd", "interest")
_BANK_FEES = ("dcardfee", "annualfee", "charge", "chrg", "penalty", "fee", "gst")
_BANK_INCOME = ("salary", "sal cr", "acmesalary")


def _boundary(words: tuple[str, ...]) -> re.Pattern[str]:
    """Match any of ``words`` as a whole word, allowing a plural "s".

    The left anchor is what does the real work: it stops "fee" matching inside
    "coffee". The right anchor keeps "fee" out of "feedback", and the optional "s"
    is there because bank narration says "SMS Charges", not "SMS Charge".
    """
    alternatives = "|".join(re.escape(w) for w in words)
    return re.compile(rf"(?<![a-z0-9])(?:{alternatives})s?(?![a-z0-9])")


_BANK_INTEREST_RE = _boundary(_BANK_INTEREST)
_BANK_FEES_RE = _boundary(_BANK_FEES)
_BANK_INCOME_RE = _boundary(_BANK_INCOME)

# All category names this module can produce — used to seed the DB.
ALL_CATEGORIES: tuple[str, ...] = (
    "Food & Dining",
    "Groceries",
    "Transport",
    "Shopping",
    "Subscriptions",
    "Bills & Utilities",
    "Health",
    "Entertainment",
    "Travel",
    "Personal Care",
    "Income",
    TRANSFERS,
    INTEREST,
    FEES,
    UNCATEGORISED,
)


def _matches(keyword: str, raw: str, key: str) -> bool:
    """Does ``keyword`` identify this merchant, in either spelling?

    ``raw`` is the lowercased merchant; ``key`` is `merchant_key`, which strips a
    glued-on city, an "EMI" prefix and other noise, then squashes to one run. The
    key is what rescues the real strings banks send: "GLENS BAKEHOUSEBANGALORE"
    and "EMI MOKOBARA LIFESTYLE PRIVBANGALORE" match nothing in the raw form and
    reduce to "glensbakehouse" and "mokobaralifestyle".

    A keyword containing a space can only match the raw string — squashing
    removed the spaces it needs.
    """
    if keyword in raw:
        return True
    return " " not in keyword and keyword in key


def categorize(merchant: str, channel: str | None) -> str:
    """Return a category name for a transaction. Never raises."""
    raw = (merchant or "").lower()
    key = merchant_key(merchant or "")

    # Bank-account movements: interest/fees first, then real merchants paid by
    # UPI (e.g. UPI→Swiggy is spend, categorised Food), else a plain transfer.
    # (Card-spend *totals* stay channel-based, so this never inflates card spend.)
    if channel and channel != "credit_card":
        if _BANK_INCOME_RE.search(raw):
            return "Income"
        if _BANK_INTEREST_RE.search(raw):
            return INTEREST
        if _BANK_FEES_RE.search(raw):
            return FEES
        for keywords, category in _MERCHANT_RULES:
            if any(_matches(k, raw, key) for k in keywords):
                return category
        return TRANSFERS

    for keywords, category in _MERCHANT_RULES:
        if any(_matches(k, raw, key) for k in keywords):
            return category
    return UNCATEGORISED
