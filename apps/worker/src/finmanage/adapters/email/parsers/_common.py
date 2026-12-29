"""Shared extraction helpers for bank-alert parsers.

Indian bank alerts vary in wording but share the same shape: an amount (Rs/INR),
a masked card ending, a merchant, and a date. These helpers pull those out; each
bank parser supplies the merchant-extraction that's specific to its template.

IMPORTANT: the parsers built on these are written against the *published/known*
shapes of Indian card alerts, not against the user's actual emails. They will
need tuning to real (redacted) samples before they're production-accurate — the
mechanism and tests are here; the exact regexes are a starting point.
"""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal, InvalidOperation

# "Rs.449.00", "Rs 2,400", "INR 320.00", "Rs. 1,499"
_AMOUNT_RE = re.compile(r"(?:rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)", re.IGNORECASE)

# "ending 1234", "ending in 1234", "XX1234", "xx 1234", "card no. XX1234", "**1234"
_LAST4_RE = re.compile(r"(?:ending(?:\s+in)?|xx|no\.?\s*xx|\*+)\s*([0-9]{4})\b", re.IGNORECASE)

# Multiple date shapes seen across banks; tried in order. Day-first (HDFC
# "20 Mar, 2026") and month-first (ICICI "Sep 21, 2025") both appear.
_DATE_FORMATS = (
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%d-%m-%y",
    "%d/%m/%y",
    "%d-%b-%Y",
    "%d-%b-%y",
    "%d %b %Y",
    "%d %b %y",
    "%b %d %Y",
    "%b %d %y",
)
# Matches day-first "20 Mar, 2026" / "13-Sep-2026" / "12/09/26", and month-first
# "Sep 21, 2025" — the comma after the month/day is optional. The month must be a
# real month name (so "INR 2,299" is never mistaken for a date).
_MON = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
_DATE_RE = re.compile(
    r"\b("
    rf"\d{{1,2}}[-/ ]{_MON},?[-/ ]*\d{{2,4}}"  # 20 Mar, 2026 / 13-Sep-2026
    rf"|{_MON}[-/ ]\d{{1,2}},?[-/ ]*\d{{2,4}}"  # Sep 21, 2025
    r"|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}"  # 12/09/26
    r")\b",
    re.IGNORECASE,
)
# A trailing "at 19:45:46" (or "at 19:45") gives us the real txn time when present.
_TIME_RE = re.compile(r"\bat\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\b", re.IGNORECASE)

# "Available balance is Rs.12,345.67" / "Avl Bal: INR 1,20,000.00" / "balance in
# your account is Rs 500". Anchored on the word "balance" so it never grabs the
# transaction amount that appears earlier in the same alert.
_BALANCE_RE = re.compile(
    r"(?:available\s+balance|avl\.?\s*bal|balance)\b[^0-9]{0,40}?(?:rs\.?|inr)\s*"
    r"([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
    re.IGNORECASE,
)


def extract_amount(text: str) -> Decimal | None:
    m = _AMOUNT_RE.search(text)
    if not m:
        return None
    try:
        return Decimal(m.group(1).replace(",", ""))
    except InvalidOperation:
        return None


def extract_last4(text: str) -> str | None:
    m = _LAST4_RE.search(text)
    return m.group(1) if m else None


def extract_balance(text: str) -> Decimal | None:
    """The "Available balance" figure an alert reports, when present."""
    m = _BALANCE_RE.search(text)
    if not m:
        return None
    try:
        return Decimal(m.group(1).replace(",", ""))
    except InvalidOperation:
        return None


def detect_channel(text: str) -> str:
    """Classify how the money moved, from mode keywords in a bank-account alert.
    Falls back to 'transfer' for an A/c-to-A/c movement with no explicit mode."""
    low = text.lower()
    if "upi" in low:
        return "upi"
    if "imps" in low:
        return "imps"
    if "neft" in low:
        return "neft"
    if "rtgs" in low:
        return "rtgs"
    if re.search(r"\batm\b", low) or "cash withdrawal" in low:
        return "atm"
    if re.search(r"\bpos\b", low) or "point of sale" in low:
        return "pos"
    return "transfer"


def extract_date(text: str, *, fallback: datetime) -> datetime:
    """Parse the first date-like token; fall back to the email's received time
    (never guess a date — a wrong date breaks the ±2-day reconciliation window)."""
    m = _DATE_RE.search(text)
    if m:
        token = m.group(1).replace(",", "").replace("/", "-").replace(" ", "-")
        token = re.sub(r"-+", "-", token)  # collapse "20--2026" style doubles
        for fmt in _DATE_FORMATS:
            try:
                d = datetime.strptime(token, fmt.replace("/", "-").replace(" ", "-"))
                hour, minute = fallback.hour, fallback.minute
                tm = _TIME_RE.search(text)
                if tm:
                    hour, minute = int(tm.group(1)), int(tm.group(2))
                return d.replace(hour=hour, minute=minute)
            except ValueError:
                continue
    return fallback
