"""Golden tests for news → holdings matching (P4-4).

The roadmap requires precision measured on a labelled set, so this *is* that set:
headlines in the shape the live feeds actually produce, hand-labelled with the
instruments they should match. Hand-labelled deliberately — generating the labels
with a model would only test whether the matcher agrees with that model.

The traps carry as much weight as the hits. A feed that surfaces Tata Motors news
under a Tata Steel holding is worse than one that misses an article, because it
teaches the reader to stop trusting the feed.
"""

from __future__ import annotations

from finmanage.news.match import Holding, match_news, topics_of

# A sample portfolio, trimmed to what matters for matching.
HOLDINGS = (
    Holding("i-tatasteel", "TATASTEEL", "TATA STEEL", "equity"),
    Holding("i-jiofin", "JIOFIN", "JIO FINANCIAL SERVICES", "equity"),
    Holding("i-vbl", "VBL", "VARUN BEVERAGES", "equity"),
    Holding("i-pplpharma", "PPLPHARMA", "PIRAMAL PHARMA", "equity"),
    Holding("i-sgb", "SGBDE31III", "SOVEREIGN GOLD BOND 2023-24 SERIES III", "equity"),
    Holding("i-quantsmall", "INF966L01689", "QUANT SMALL CAP FUND", "mf"),
    Holding("i-hdfcmid", "INF179K01XQ0", "HDFC MID CAP FUND", "mf"),
    Holding("i-sensex", "INF179K01WN9", "HDFC BSE SENSEX INDEX FUND", "mf"),
    Holding("i-sbigold", "INF200K01RP8", "SBI GOLD FUND", "mf"),
    Holding("i-nasdaq", "INF109KC1U50", "ICICI PRUDENTIAL NASDAQ 100 INDEX FUND", "mf"),
    Holding("i-dspenergy", "INF740K01QA7", "DSP NATURAL RESOURCES AND NEW ENERGY FUND", "mf"),
    Holding("i-axisarb", "INF846K01U09", "AXIS INCOME PLUS ARBITRAGE OMNI FOF", "mf"),
)


def matched(title: str, summary: str = "") -> set[str]:
    return {m.instrument_id for m in match_news(title=title, summary=summary, holdings=HOLDINGS)}


# ── hits ────────────────────────────────────────────────────────────────────


def test_company_named_in_the_headline() -> None:
    assert matched("Tata Steel Q2 profit rises 12% on higher volumes") == {"i-tatasteel"}


def test_company_named_only_in_the_summary() -> None:
    """Feeds routinely put the company in the body, not the title."""
    assert matched(
        "Metal stocks rally",
        "Gains were led by Tata Steel after an upgrade from brokerages.",
    ) == {"i-tatasteel"}


def test_registry_suffixes_do_not_block_a_match() -> None:
    assert matched("Varun Beverages Ltd expands Zimbabwe operations") == {"i-vbl"}
    assert matched("Piramal Pharma Limited gets USFDA nod") >= {"i-pplpharma"}


def test_ticker_alone_matches() -> None:
    assert matched("JIOFIN hits 52-week high") == {"i-jiofin"}


def test_shortened_press_name_matches() -> None:
    """The press writes "Jio Financial", the registry says "Jio Financial Services"."""
    assert matched("Jio Financial gains after NBFC licence approval") == {"i-jiofin"}


# ── themes ──────────────────────────────────────────────────────────────────


def test_gold_news_reaches_the_gold_fund_and_the_bond() -> None:
    assert matched("Gold hits record high as bullion demand surges") == {"i-sbigold", "i-sgb"}


def test_smallcap_selloff_reaches_only_the_smallcap_fund() -> None:
    hit = matched("Nifty smallcap index falls 3% as investors book profits")
    assert hit == {"i-quantsmall"}


def test_sensex_moves_do_not_light_up_smallcaps() -> None:
    hit = matched("Sensex closes flat ahead of the RBI policy meeting")
    assert "i-sensex" in hit
    assert "i-quantsmall" not in hit and "i-hdfcmid" not in hit


def test_us_tech_reaches_the_nasdaq_fund() -> None:
    assert matched("Nasdaq slides as big tech earnings disappoint") == {"i-nasdaq"}


def test_crude_reaches_the_energy_fund() -> None:
    assert matched("Crude oil prices jump after OPEC output cut") == {"i-dspenergy"}


def test_rate_news_reaches_the_debt_fund() -> None:
    assert matched("RBI holds repo rate, bond yields ease") >= {"i-axisarb"}


# ── traps: these must match nothing ──────────────────────────────────────────


def test_a_different_tata_company_is_not_a_match() -> None:
    """The whole reason fuzzy matching was rejected: "Tata Motors" and "Tata Steel"
    differ by one token out of two, so no similarity threshold separates them."""
    assert matched("Tata Motors Q2 profit jumps on JLR strength") == set()
    assert matched("TCS wins $1bn deal in Europe") == set()
    assert matched("Tata Power commissions new solar capacity") == {"i-dspenergy"}


def test_a_company_we_do_not_hold_is_not_a_match() -> None:
    assert matched("Infosys raises FY27 revenue guidance") == set()
    assert matched("HDFC Bank reports steady deposit growth") == set()


def test_a_substring_of_a_ticker_is_not_a_match() -> None:
    """Space padding is the word boundary — "VBL" must not match inside a word."""
    assert matched("VBLData Systems announces merger") == set()


def test_goldman_is_not_gold() -> None:
    assert matched("Goldman Sachs raises India growth forecast") == set()


# ── topics ──────────────────────────────────────────────────────────────────


def test_topics_are_recorded_even_for_unheld_subjects() -> None:
    assert "banking" in topics_of("Bank Nifty surges as PSU banks rally", None)


def test_precision_and_recall_on_the_labelled_set() -> None:
    """Aggregate the cases above into the measure the roadmap asks for."""
    labelled: list[tuple[str, set[str]]] = [
        ("Tata Steel Q2 profit rises 12%", {"i-tatasteel"}),
        ("JIOFIN hits 52-week high", {"i-jiofin"}),
        ("Varun Beverages Ltd expands operations", {"i-vbl"}),
        ("Gold hits record high as bullion demand surges", {"i-sbigold", "i-sgb"}),
        ("Nifty smallcap index falls 3%", {"i-quantsmall"}),
        ("Nasdaq slides as big tech earnings disappoint", {"i-nasdaq"}),
        ("Crude oil prices jump after OPEC output cut", {"i-dspenergy"}),
        ("Tata Motors Q2 profit jumps on JLR strength", set()),
        ("Infosys raises FY27 revenue guidance", set()),
        ("Goldman Sachs raises India growth forecast", set()),
        ("VBLData Systems announces merger", set()),
    ]
    tp = fp = fn = 0
    for title, expected in labelled:
        got = matched(title)
        tp += len(got & expected)
        fp += len(got - expected)
        fn += len(expected - got)

    precision = tp / (tp + fp) if tp + fp else 1.0
    recall = tp / (tp + fn) if tp + fn else 1.0
    # Precision is the one that must not slip: a wrong item in the feed costs more
    # trust than a missing one costs information.
    assert precision == 1.0, f"precision {precision:.2f} (fp={fp})"
    assert recall >= 0.9, f"recall {recall:.2f} (fn={fn})"


# ── false positives found on the live feeds, not in a clean fixture ──────────


def test_an_idiom_is_not_a_commodity_story() -> None:
    """Live feeds produced "August IPOs strike gold as listing gains top 100%"."""
    assert matched("August IPOs strike gold as listing gains top 100%") == set()


def test_a_market_roundup_body_does_not_match_every_theme() -> None:
    """The reason themes read the title only.

    A daily wrap names gold, crude, bond yields and the Nasdaq in one paragraph.
    Matching its body lit up four unrelated holdings on a single article.
    """
    hit = matched(
        "FPIs withdraw Rs 13,138 crore from equities in Sep amid global uncertainty",
        "Bond yields firmed, crude oil rose past $100, gold slipped and the Nasdaq "
        "fell as investors weighed the Fed's next move.",
    )
    assert hit == set()


def test_a_company_in_the_body_still_matches() -> None:
    """Names keep matching the body — the round-up rule is about themes only."""
    assert matched(
        "Metal stocks lead the rally",
        "Tata Steel rose 4% after an upgrade.",
    ) == {"i-tatasteel"}


def test_feed_titles_are_not_double_escaped() -> None:
    """Feeds send `&amp;amp;`; one decode leaves "S&amp;P 500" showing literally."""
    from finmanage.news.rss import parse_feed

    xml = (
        "<rss><channel><item>"
        "<title>Dow Jones | S&amp;amp;P 500 slips</title>"
        "<link>https://example.com/a?utm_source=x</link>"
        "</item></channel></rss>"
    )
    item = parse_feed("Test", xml)[0]
    assert item.title == "Dow Jones | S&P 500 slips"
    # …and the tracking query string is dropped, or dedup would never fire.
    assert item.url == "https://example.com/a"


def test_fed_news_reaches_us_funds_but_not_the_indian_debt_fund() -> None:
    """A Fed decision is a US-market event. Indian rate keywords ("repo rate",
    "mpc") must not fire a US fund, and "fomc" must not fire the Indian one."""
    hit = matched("Federal Reserve issues FOMC statement")
    assert "i-axisarb" not in hit
    assert matched("RBI holds repo rate, bond yields ease") >= {"i-axisarb"}


def test_a_nasdaq_fund_is_also_us_equity() -> None:
    """A Fed decision moves the Nasdaq, so it must reach a Nasdaq fund — the fund
    carries both themes rather than us_tech alone."""
    assert matched("Federal Reserve issues FOMC statement") >= {"i-nasdaq"}
    assert matched("Nasdaq slides as big tech earnings disappoint") >= {"i-nasdaq"}
