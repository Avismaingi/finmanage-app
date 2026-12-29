"""Themes — the bridge between a fund and the news, when look-through is impossible.

79% of this portfolio sits in mutual funds, and news is written about *companies*.
Matching a fund to a headline properly would need its underlying holdings, which
no free source provides: Kite's MF endpoints return only your units, AMFI
publishes NAVs, and the AMCs' monthly disclosure emails are announcements linking
to a landing page rather than data. Scraping eight AMC sites was judged too
fragile to base a feature on.

What we do have is the fund's *name*, and Indian market news talks in exactly the
terms those names use — "smallcap index falls 3%", "gold hits record",
"Nasdaq tech selloff". So a fund is matched at the level of its asset class.

This is a coarser claim than "this fund holds the company in this headline", and
it is labelled as such everywhere it surfaces (`news_matches.kind = 'theme'`).
Saying less, accurately, beats implying a precision we do not have.
"""

from __future__ import annotations

from .normalise import contains, normalise

#: Theme tag → fragments that, appearing in a fund's name, imply that theme.
#: Matched against the normalised fund name, so "HDFC MID CAP FUND" → "mid cap".
_FUND_NAME_THEMES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("smallcap", ("small cap", "smallcap")),
    ("midcap", ("mid cap", "midcap")),
    ("largecap", ("large cap", "largecap", "bluechip", "blue chip")),
    ("flexicap", ("flexi cap", "flexicap", "multi cap", "multicap")),
    ("sensex", ("sensex",)),
    ("nifty50", ("nifty 50", "nifty50")),
    ("niftynext50", ("nifty next 50", "next 50")),
    ("gold", ("gold", "sovereign gold")),
    ("silver", ("silver",)),
    ("us_tech", ("nasdaq", "fang", "nyse fang")),
    # Nasdaq and FANG funds carry BOTH: they are US tech *and* US equity, so a
    # Fed decision reaches them as well as a chip-sector story. Without this a
    # Nasdaq fund saw nothing from the Fed feed, which is plainly wrong.
    ("us_equity", ("us specific", "us equity", "america", "global", "nasdaq", "fang")),
    ("energy", ("natural resources", "new energy", "energy", "power")),
    ("pharma", ("pharma", "healthcare")),
    ("banking", ("banking", "financial services", "bank")),
    ("debt", ("income", "arbitrage", "debt", "gilt", "liquid", "bond")),
    ("index", ("index", "etf")),
)

#: Theme tag → phrases in a *headline* that mean the theme is being discussed.
#: Deliberately narrow. A theme that fires on a common word puts noise in the feed
#: of every holding that carries it, which is worse than missing an article.
_HEADLINE_THEMES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("smallcap", ("smallcap", "small cap", "small caps", "nifty smallcap", "bse smallcap")),
    ("midcap", ("midcap", "mid cap", "mid caps", "nifty midcap", "bse midcap")),
    ("largecap", ("largecap", "large cap", "bluechip", "blue chip")),
    ("flexicap", ("flexi cap", "flexicap", "multi cap")),
    ("sensex", ("sensex",)),
    ("nifty50", ("nifty 50", "nifty50")),
    ("niftynext50", ("nifty next 50",)),
    ("gold", ("gold", "bullion", "sovereign gold bond", "gold etf", "gold price")),
    ("silver", ("silver",)),
    (
        "us_tech",
        ("nasdaq", "fang", "magnificent seven", "us tech", "wall street tech", "big tech"),
    ),
    # "federal reserve"/"fomc" belong here rather than under `debt`: a Fed decision
    # is a US-market event, and the Indian rate keywords ("repo rate", "mpc") must
    # not fire a US fund, nor the reverse.
    (
        "us_equity",
        (
            "s&p 500",
            "s and p 500",
            "dow jones",
            "wall street",
            "us stocks",
            "federal reserve",
            "fomc",
        ),
    ),
    ("energy", ("crude", "crude oil", "oil prices", "opec", "renewable", "solar", "power sector")),
    ("pharma", ("pharma", "pharmaceutical", "drugmaker", "usfda")),
    ("banking", ("banking stocks", "bank nifty", "psu banks", "private banks")),
    ("debt", ("repo rate", "bond yield", "bond yields", "g-sec", "gsec", "rbi policy", "mpc")),
)


def themes_for_fund(name: str) -> frozenset[str]:
    """Themes implied by a fund's name.

    "DSP NATURAL RESOURCES AND NEW ENERGY FUND" → {"energy"}; "HDFC BSE SENSEX
    INDEX FUND" → {"sensex", "index"}. Returns an empty set rather than guessing
    when the name says nothing recognisable.
    """
    hay = normalise(name)
    return frozenset(
        theme for theme, fragments in _FUND_NAME_THEMES if any(contains(hay, f) for f in fragments)
    )


#: Phrases where a theme word is being used figuratively. Checked before the theme
#: fires, because "August IPOs strike gold" is not a commodity story, and an
#: article like that in a gold fund's feed teaches the reader to ignore the feed.
_IDIOMS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("gold", ("strike gold", "strikes gold", "struck gold", "gold standard", "gold rush")),
    ("silver", ("silver lining", "silver bullet")),
)


def themes_in_headline(text: str) -> dict[str, str]:
    """Themes a headline discusses, mapped to the phrase that said so.

    Callers pass the **title only**, deliberately. Matching the summary too was
    tried against the live feeds and flooded the results: a daily market wrap
    mentions gold, crude, bond yields and the Nasdaq in one paragraph, so a single
    round-up lit up four unrelated holdings. A headline states what a piece is
    *about*; its body mentions everything in passing. Company names are different
    and still match the body (see `match.py`) — a company named anywhere in the
    text is a real mention of that company.

    The phrase is kept so the feed can show *why* an item is there. A match
    without its evidence is one the reader cannot judge or correct.
    """
    hay = normalise(text)
    found: dict[str, str] = {}
    for theme, phrases in _HEADLINE_THEMES:
        idioms = next((words for name, words in _IDIOMS if name == theme), ())
        if any(contains(hay, idiom) for idiom in idioms):
            continue
        for phrase in phrases:
            if contains(hay, phrase):
                # First (longest-listed) phrase wins; the rest would say the same thing.
                found.setdefault(theme, phrase)
                break
    return found
