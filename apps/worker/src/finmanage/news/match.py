"""Match a news item to the instruments a user holds.

Pure: no DB, no network, no model. Given the holdings and a headline, the same
input always produces the same output, which is what lets the golden fixture in
``tests/test_news_match.py`` assert precision and recall and fail the build when a
keyword change regresses them.

Two paths, because the portfolio holds two different kinds of thing:

* **equity** matches by identity — the company's name or ticker is in the text;
* **funds** match by theme — the headline discusses their asset class, because
  their underlying holdings are not obtainable (see ``themes.py``).

Every match carries the literal text that caused it. A feed that asserts
relevance without evidence cannot be judged or corrected by the person reading it.
"""

from __future__ import annotations

from dataclasses import dataclass

from .normalise import aliases_for, contains, normalise
from .themes import themes_for_fund, themes_in_headline


@dataclass(frozen=True, slots=True)
class Holding:
    """The little a matcher needs to know about something the user owns."""

    instrument_id: str
    symbol: str
    name: str | None
    kind: str  # 'equity' | 'mf' | 'etf' | …


@dataclass(frozen=True, slots=True)
class Match:
    instrument_id: str
    #: 'name' — the company was named (high confidence).
    #: 'theme' — the asset class was discussed (medium; see themes.py).
    kind: str
    #: The literal text that matched, shown to the reader.
    reason: str


def match_news(
    *, title: str, summary: str | None, holdings: tuple[Holding, ...]
) -> tuple[Match, ...]:
    """Instruments this item is about, with the evidence for each.

    The summary is searched alongside the title because feeds often put the
    company only in the body. Matching stays strict enough that this does not
    turn round-up articles into a match for everything: an alias must appear
    whole, and the fund themes are narrow phrases rather than common words.
    """
    hay = normalise(f"{title} {summary or ''}")
    out: list[Match] = []

    # Themes from the TITLE only; names may match the body. See themes.py — a
    # round-up's body names every asset class, so theme-matching it put four
    # unrelated holdings on one article.
    headline_themes = themes_in_headline(title)

    for holding in holdings:
        if holding.kind == "equity":
            for alias in aliases_for(holding.symbol, holding.name):
                if contains(hay, alias):
                    out.append(
                        Match(
                            instrument_id=holding.instrument_id,
                            kind="name",
                            reason=normalise(alias).strip(),
                        )
                    )
                    break  # one reason per instrument is enough to explain it

        # A fund cannot be named in market news, but its asset class can be. Equity
        # also takes theme matches — a gold bond is genuinely about gold — but only
        # when its name did not already match, so the stronger reason wins.
        already_named = any(m.instrument_id == holding.instrument_id for m in out)
        if already_named:
            continue
        for theme in themes_for_fund(holding.name or holding.symbol):
            phrase = headline_themes.get(theme)
            if phrase:
                out.append(Match(instrument_id=holding.instrument_id, kind="theme", reason=phrase))
                break

    return tuple(out)


def topics_of(title: str, summary: str | None) -> tuple[str, ...]:
    """Theme tags for an item, independent of whether anything is held.

    Stored on ``news_items.topics`` so the feed can be filtered by subject even
    for instruments the user does not own yet.
    """
    del summary  # topics describe what the piece is about, which is its title
    return tuple(sorted(themes_in_headline(title)))
