"""Reconciliation core (IMPLEMENTATION_PLAN.md §5.3) — the single most likely
source of silently-wrong spend numbers, so it lives as pure, exhaustively-tested
logic with no DB or email dependency.

Two keys, for two different jobs:

* ``dedupe_hash`` includes the date — it backs the DB's ``unique(account_id,
  dedupe_hash)`` and catches *literal* re-ingestion of the same email/line.
* ``match_key`` is date-free — an alert fires on authorisation and the statement
  records settlement one or two days later, so matching those two can't include
  the date. The caller looks up existing rows by ``match_key`` within a ±2-day
  window and hands them to :func:`reconcile`, which makes the decision.

Nothing here deletes or nets anything — ambiguity becomes a ``review`` decision.
The DB layer (added when Gmail ingestion lands) simply applies the returned action.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from .models import Confidence, Direction, ExistingTransaction, RawTransaction, TxnSource

MATCH_WINDOW_DAYS = 2  # auth-date alert vs settlement-date statement line
REFUND_WINDOW_DAYS = 30  # a reversal can land weeks after the original charge

# Location codes, rails, and filler that add noise but no identity to a merchant
# string. Heuristic and deliberately conservative — better to under-strip (two
# variants of one merchant stay distinct) than over-strip (two merchants collide).
_NOISE_TOKENS = frozenset(
    {
        "blr",
        "del",
        "mum",
        "hyd",
        "che",
        "kol",
        "pun",
        "pune",
        "ncr",
        "gurgaon",
        "noida",
        "india",
        "in",
        "ind",
        "pvt",
        "ltd",
        "limited",
        "online",
        "payment",
        "pmt",
        "txn",
        "ref",
        "pos",
        "emi",
        "upi",
        "neft",
        "imps",
        "www",
        "com",
        "co",
        "the",
    }
)


def _quantize(amount: Decimal) -> str:
    return str(Decimal(amount).quantize(Decimal("0.01")))


# Full city names that card networks glue onto the merchant with no separator
# ("ZOMATOGURGAON", "BLINKITGURGAON"). Stripped from the end of the squashed key
# so a statement merchant reconciles with the shorter alert merchant ("ZOMATO").
# Longest first: "newdelhi" must be tried before "delhi", or "zomatonewdelhi"
# strips to "zomatonew" instead of "zomato".
_CITY_SUFFIXES = (
    "chandigarh",
    "ahmedabad",
    "bangalore",
    "bengaluru",
    "hyderabad",
    "gurugram",
    "newdelhi",
    "chennai",
    "gurgaon",
    "kolkata",
    "jaipur",
    "mohali",
    "mumbai",
    "delhi",
    "noida",
    "pune",
)


def _strip_city(squashed: str) -> str:
    for city in _CITY_SUFFIXES:
        if squashed.endswith(city) and len(squashed) > len(city):
            return squashed[: -len(city)]
    return squashed


def merchant_key(merchant_raw: str) -> str:
    """Normalise a merchant string to an identity key for matching.

    Lowercase, punctuation → spaces, drop noise tokens and long digit runs
    (terminal/reference ids), then **squash to a single run** and strip a trailing
    city name. "AMAZON RETAIL BLR" → "amazonretail"; "ZOMATOGURGAON" → "zomato";
    "UBER *TRIP" → "ubertrip".

    The squash matters: a card network glues the city on with no separator, and
    the city can itself contain a space, so the word boundary lands *inside* the
    city name — "ZOMATO" + "NEW DELHI" arrives as "ZOMATONEW DELHI". Stripping
    per-token left "zomatonew", which never matched the alert's "zomato", and
    every Zomato charge was stored twice (once from the alert, once from the
    statement). Squashing first makes "ZOMATOGURGAON", "ZOMATONEW DELHI" and
    "ZOMATO NEW DELHI" all collapse to the same key.

    The key is opaque — only equality matters — so the lack of separators is
    fine. It is an input to ``dedupe_hash``/``match_key``, so any change here
    invalidates stored hashes and needs a backfill.
    """
    tokens = re.sub(r"[^a-z0-9]+", " ", merchant_raw.lower()).split()
    kept = [t for t in tokens if t and t not in _NOISE_TOKENS and not (t.isdigit() and len(t) >= 4)]
    return _strip_city("".join(kept)) or merchant_raw.lower().strip()


# A statement line truncates the merchant to a fixed column width before the
# city is appended, so its key can be shorter than the alert's — and the clip can
# land mid-city, gluing a fragment onto a word that would otherwise have been
# dropped as noise. "PTM*ZOMATO LIMITED" reduces to "ptmzomato" (ltd/limited are
# noise) while the statement's "PTM*ZOMATO LIMITEDNEW DELH" keeps the glued
# "limitednew" and reduces to "ptmzomatolimitednewdelh": a true prefix, but only
# nine characters of it.
#
# Eight is the floor. Below that a shared prefix means nothing — "amazon" would
# swallow every Amazon entity. Above it, a false pair would need two *different*
# merchants to charge an identical amount to the paisa, on the same account, on
# the same day, and share eight leading characters.
#
# This governs comparison only, never the key itself: changing `merchant_key`
# invalidates every stored `dedupe_hash` and `merchant_normalized` and forces a
# backfill, whereas tuning this does not.
MIN_PREFIX_MATCH = 8


def merchant_matches(a: str, b: str) -> bool:
    """True when two normalised keys denote the same merchant.

    Exact equality, or one being a long-enough prefix of the other. The prefix
    case covers the two shapes the real data produces that equality misses:

    * statement truncation — "amazonpayecommerc" vs "amazonpayecommerce"
    * a trailing qualifier the alert omits — "amnordvpncom" vs
      "amnordvpncomlondon"

    Both are checked *within* an already-narrow candidate set (same account, same
    exact amount, ±2 days), so a false pair would need two different merchants to
    charge an identical amount on the same account within two days AND share a
    12-character prefix. Equality alone leaves duplicate pairs behind.
    """
    if a == b:
        return True
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    return len(short) >= MIN_PREFIX_MATCH and long.startswith(short)


def is_balance_duplicate(
    new: RawTransaction, candidates: tuple[ExistingTransaction, ...]
) -> ExistingTransaction | None:
    """The candidate that is unmistakably ``new`` again, by running balance.

    A bank alert and its statement line can share nothing textually — "IMPS to
    ··2222" against the payee's name — so merchant matching cannot pair them. The
    balance can: two genuinely separate debits of the same amount on the same day
    must leave the account at *different* balances. An identical balance means one
    movement recorded twice.

    Returns None when either side lacks a balance, since absence proves nothing.
    """
    if new.running_balance is None:
        return None
    for c in candidates:
        if (
            c.running_balance is not None
            and c.running_balance == new.running_balance
            and c.direction == new.direction
            and c.txn_at.date() == new.txn_at.date()
        ):
            return c
    return None


def dedupe_hash(
    account_id: str, amount: Decimal, last4: str | None, txn_date_iso: str, m_key: str
) -> str:
    """Exact, date-inclusive — for the unique constraint / literal-dup detection."""
    payload = f"{account_id}|{_quantize(amount)}|{last4 or ''}|{txn_date_iso}|{m_key}"
    return hashlib.sha256(payload.encode()).hexdigest()


def match_key(account_id: str, amount: Decimal, last4: str | None, m_key: str) -> str:
    """Date-free — for the ±2-day fuzzy lookup that pairs an alert to its statement line."""
    payload = f"{account_id}|{_quantize(amount)}|{last4 or ''}|{m_key}"
    return hashlib.sha256(payload.encode()).hexdigest()


Action = Literal[
    "insert_confirmed",  # persist as confirmed (statement, or manual entry)
    "insert_provisional",  # persist as provisional (alert with no statement yet)
    "upgrade",  # a statement confirms an existing provisional alert row → target_id
    "link_refund",  # a credit reverses a prior debit → target_id (never net silently)
    "duplicate",  # already recorded → skip (target_id = the row it matches)
    "review",  # genuinely ambiguous → surface in the review queue, decide nothing
]


@dataclass(frozen=True, slots=True)
class Decision:
    action: Action
    reason: str
    target_id: str | None = None


def _day_gap(a: RawTransaction, b: ExistingTransaction) -> int:
    return abs((a.txn_at.date() - b.txn_at.date()).days)


def reconcile(
    new: RawTransaction,
    candidates: tuple[ExistingTransaction, ...] = (),
    *,
    refund_candidates: tuple[ExistingTransaction, ...] = (),
) -> Decision:
    """Decide what to do with ``new``.

    ``candidates`` — existing rows sharing ``new``'s match_key (same account, amount,
    last4, merchant). ``refund_candidates`` — existing *debit* rows with the same
    amount/last4/merchant (opposite direction), for reversal detection. The caller
    supplies these from the DB; the day-window rules are applied here so the whole
    decision is reproducible in a test.
    """
    # 1. Literal duplicate — the exact same source artefact seen twice.
    if new.source_ref:
        for c in candidates:
            if c.source_ref and c.source_ref == new.source_ref:
                return Decision("duplicate", "same source_ref", c.id)

    # 2. Refund / reversal — a credit that reverses an earlier debit. Link, never net.
    if new.direction == Direction.CREDIT:
        reversible = [
            c
            for c in refund_candidates
            if c.direction == Direction.DEBIT
            and (new.txn_at.date() - c.txn_at.date()).days in range(0, REFUND_WINDOW_DAYS + 1)
        ]
        if reversible:
            best = min(reversible, key=lambda c: (new.txn_at.date() - c.txn_at.date()).days)
            return Decision("link_refund", "credit reverses a prior debit", best.id)

    # 3. Same-direction matches within the ±2-day window.
    matches = [
        c
        for c in candidates
        if c.direction == new.direction and _day_gap(new, c) <= MATCH_WINDOW_DAYS
    ]

    if new.source == TxnSource.STATEMENT:
        provisional = [c for c in matches if c.confidence == Confidence.PROVISIONAL]
        if provisional:
            best = min(provisional, key=lambda c: _day_gap(new, c))
            return Decision("upgrade", "statement confirms a prior alert", best.id)
        if any(c.source == TxnSource.STATEMENT for c in matches):
            already = next(c for c in matches if c.source == TxnSource.STATEMENT)
            return Decision("duplicate", "statement line already recorded", already.id)
        return Decision("insert_confirmed", "statement line, no prior alert")

    # Alert or manual entry.
    if matches:
        return Decision("duplicate", "already recorded for this period", matches[0].id)
    if new.source == TxnSource.MANUAL:
        return Decision("insert_confirmed", "manual entry")
    return Decision("insert_provisional", "alert, awaiting statement confirmation")
