"""News ingestion — fetch feeds, store items, match them to holdings.

Unlike spend, news is *shared* reference data: the same article is one row
regardless of who holds what. Only the matches are per-portfolio, and those live
in `news_matches`.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field

import structlog

from finmanage.db.session import raw_connection
from finmanage.news.match import Holding, Match, match_news, topics_of
from finmanage.news.nse import fetch_announcements
from finmanage.news.rss import FEEDS, NewsItem, fetch_all

log = structlog.get_logger()


@dataclass(slots=True)
class NewsIngestSummary:
    fetched: int = 0
    announcements: int = 0
    inserted: int = 0
    matched_items: int = 0
    matches: int = 0
    by_source: dict[str, int] = field(default_factory=dict)


def ingest_news(*, feeds: tuple[tuple[str, str], ...] = FEEDS) -> NewsIngestSummary:
    """Pull every feed, store new items, and link them to instruments held."""
    summary = NewsIngestSummary()
    items = fetch_all(feeds)
    summary.fetched = len(items)

    with raw_connection() as conn, conn.cursor() as cur:
        # Everything currently held, by anyone. News is shared, so one pass over
        # the union of holdings is enough — the per-user split happens at read
        # time through news_matches → instruments → holdings_snapshots.
        cur.execute(
            """
            select distinct i.id, i.symbol, i.name, i.kind
              from holdings_snapshots h join instruments i on i.id = h.instrument_id
             where h.as_of_date = (select max(as_of_date) from holdings_snapshots)
            """
        )
        holdings = tuple(
            Holding(instrument_id=str(r[0]), symbol=str(r[1]), name=r[2], kind=str(r[3]))
            for r in cur.fetchall()
        )

        # Corporate filings carry the exact NSE symbol, so they are matched by
        # identity rather than by the alias index — no inference involved. They
        # are folded into the same item stream so dedup, storage and the feed all
        # treat them the same way.
        by_symbol = {h.symbol.upper(): h for h in holdings if h.kind == "equity"}
        announcements = fetch_announcements(frozenset(by_symbol))
        summary.announcements = len(announcements)
        exact: dict[str, str] = {}
        for a in announcements:
            title = f"{a.company}: {a.subject}"
            raw_hash = hashlib.sha256(f"{a.url}|{title.lower()}".encode()).hexdigest()
            exact[raw_hash] = by_symbol[a.symbol].instrument_id
            items.append(
                NewsItem(
                    source="NSE filings",
                    url=a.url,
                    title=title,
                    summary=a.body,
                    published_at=a.published_at,
                    raw_hash=raw_hash,
                )
            )
        items.sort(key=lambda i: i.published_at)
        for item in items:
            summary.by_source[item.source] = summary.by_source.get(item.source, 0) + 1

        for item in items:
            instrument_id = exact.get(item.raw_hash)
            matches = (
                (Match(instrument_id=instrument_id, kind="name", reason="NSE filing"),)
                if instrument_id
                else match_news(title=item.title, summary=item.summary, holdings=holdings)
            )
            tickers = sorted({m.instrument_id for m in matches})
            topics = list(topics_of(item.title, item.summary))

            # `raw_hash` is unique, so re-seeing an article is a no-op. RETURNING
            # yields nothing on conflict, which is exactly how we count inserts.
            cur.execute(
                """
                insert into news_items
                    (source, url, title, summary, published_at, tickers, topics, raw_hash)
                values (%s, %s, %s, %s, %s, %s, %s, %s)
                on conflict (raw_hash) do nothing
                returning id
                """,
                (
                    item.source,
                    item.url,
                    item.title,
                    item.summary,
                    item.published_at,
                    tickers,
                    topics,
                    item.raw_hash,
                ),
            )
            row = cur.fetchone()
            if row is None:
                continue  # already stored, with its matches
            summary.inserted += 1
            news_id = str(row[0])

            if matches:
                summary.matched_items += 1
            for m in matches:
                cur.execute(
                    """
                    insert into news_matches (news_item_id, instrument_id, kind, reason)
                    values (%s, %s, %s, %s)
                    on conflict do nothing
                    """,
                    (news_id, m.instrument_id, m.kind, m.reason),
                )
                summary.matches += 1

    log.info(
        "ingest_news.done",
        fetched=summary.fetched,
        inserted=summary.inserted,
        matched_items=summary.matched_items,
        matches=summary.matches,
        by_source=summary.by_source,
    )
    return summary


def run() -> None:
    """Scheduler entry point.

    Takes no user: news is shared reference data, so one pull serves everyone.
    Exceptions are swallowed with a log — a feed going down must not stop the
    scheduler thread, and the next run is an hour away regardless.
    """
    try:
        ingest_news()
    except Exception:  # a background job must never kill its scheduler thread
        log.exception("ingest_news.failed")
