"""Text normalisation for news matching.

The whole matcher rests on this file. Every variation we actually need to absorb —
case, punctuation, whitespace, corporate suffixes, "&" versus "and" — is finite
and known, so it is handled here deterministically instead of being tolerated by a
similarity score.

That choice is the point. Any edit-distance threshold loose enough to match
"Tata Steel Ltd" against "TATA STEEL" is also loose enough to match "Tata Motors"
against "Tata Steel": the two differ by one token out of two, so the lexical
distance is comparable and the difference is semantic. No threshold separates
them. Worse, a score is not an explanation — "0.82" cannot tell a reader why an
article about Tata Motors turned up under their steel holding, whereas
`matched "tata steel"` can.
"""

from __future__ import annotations

import re

#: Corporate boilerplate that appears in registry names but never in a headline's
#: phrasing of the same company. "TATA STEEL LTD" and "Tata Steel" must collapse
#: to one string.
_SUFFIX_NOISE = (
    "ltd",
    "limited",
    "ltd.",
    "pvt",
    "private",
    "corporation",
    "corp",
    "company",
    "co",
    "inc",
    "plc",
)

_PUNCT = re.compile(r"[^a-z0-9&]+")


def normalise(text: str) -> str:
    """Lowercase, punctuation to single spaces, "&" to "and", noise words dropped.

    Returns a space-padded string, which is what makes containment safe: see
    :func:`contains`.
    """
    lowered = (text or "").lower().replace("&", " and ")
    words = _PUNCT.sub(" ", lowered).split()
    kept = [w for w in words if w not in _SUFFIX_NOISE]
    return f" {' '.join(kept)} "


def contains(haystack: str, needle: str) -> bool:
    """Whole-word containment of ``needle`` (raw) in ``haystack`` (already normalised).

    The space padding *is* the word boundary, which is why both sides are padded:
    " vbl " cannot match inside "vbldata", and " gold " cannot match "goldman".
    Plain ``in`` on a padded string does this in linear time with none of a
    regex's backtracking, and stays readable.
    """
    if not needle:
        return False
    return normalise(needle) in haystack


def aliases_for(symbol: str, name: str | None) -> tuple[str, ...]:
    """The strings a headline might use for this instrument.

    The ticker, the registered name, and the name with its leading group word
    kept — never a bare fragment. "Tata" alone would drag Tata Motors, TCS and
    Tata Power into a steel holding's feed, so the *full* name has to appear.
    """
    out: list[str] = []
    ticker = (symbol or "").strip()
    if len(ticker) >= 3:
        out.append(ticker)

    cleaned = normalise(name or "").strip()
    if cleaned and cleaned != normalise(ticker).strip():
        out.append(cleaned)
        # Registry names often trail a qualifier the press omits: "JIO FINANCIAL
        # SERVICES" is written "Jio Financial". Keep the first two words as a
        # second alias only when that still leaves something distinctive.
        words = cleaned.split()
        if len(words) > 2 and len(" ".join(words[:2])) >= 10:
            out.append(" ".join(words[:2]))

    # Preserve order, drop duplicates.
    return tuple(dict.fromkeys(a for a in out if a))
