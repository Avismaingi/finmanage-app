"""RSS ingestion for Indian market news.

Plain HTTP and the stdlib XML parser — a feed is a list of items with a title, a
link and a date, and nothing here needs a dependency for that.

Every source is free and keyless. Each was checked to actually respond before
being listed; Reuters India, which the original plan named, is **not** here
because they retired their public feeds and the endpoint now fails to resolve.
"""

from __future__ import annotations

import hashlib
import html
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit, urlunsplit
from xml.etree import ElementTree

import httpx
import structlog

log = structlog.get_logger()

#: (source name, feed url). Verified responding 2026-09-14.
FEEDS: tuple[tuple[str, str], ...] = (
    ("Economic Times", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"),
    ("Livemint", "https://www.livemint.com/rss/markets"),
    ("Business Standard", "https://www.business-standard.com/rss/markets-106.rss"),
    ("Moneycontrol", "https://www.moneycontrol.com/rss/marketreports.xml"),
    ("RBI", "https://www.rbi.org.in/pressreleases_rss.xml"),
    # Fed monetary-policy releases. Relevant because a quarter of this portfolio's
    # fund exposure is US equity/tech, and Fed decisions move Indian bond yields
    # too. Note these are *past* releases — the Fed publishes no feed of upcoming
    # meeting dates, so there is no forward macro calendar available to ingest.
    ("US Fed", "https://www.federalreserve.gov/feeds/press_monetary.xml"),
)

#: Browsers are served; a default python-httpx agent gets 403 from several of these.
_UA = "Mozilla/5.0 (compatible; FinManage/1.0; +personal-use)"

_TAGS = re.compile(r"<[^>]+>")


@dataclass(frozen=True, slots=True)
class NewsItem:
    source: str
    url: str
    title: str
    summary: str | None
    published_at: datetime
    raw_hash: str


def _canonical(url: str) -> str:
    """Drop the query string and fragment.

    Feeds append per-fetch tracking (`?utm_source=…`), so the raw URL changes
    every poll and would defeat deduplication entirely — the same article would
    arrive as a new row on every run.
    """
    parts = urlsplit(url.strip())
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def _clean(text: str | None) -> str:
    """Strip tags, decode entities, collapse whitespace.

    Feeds arrive double-escaped: the XML parser turns `&amp;amp;` into `&amp;`,
    which then renders literally as "S&amp;P 500" in the UI. Unescaping again
    after parsing is what actually yields "S&P 500".
    """
    stripped = _TAGS.sub(" ", text or "")
    return " ".join(html.unescape(stripped).split())


def _published(raw: str | None) -> datetime:
    """Parse an RFC-822 date, falling back to now.

    A feed with a malformed date should still yield its articles; dropping them
    would lose real news over a formatting detail.
    """
    if raw:
        try:
            parsed = parsedate_to_datetime(raw)
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except (TypeError, ValueError):
            pass
    return datetime.now(UTC)


def _text(node: ElementTree.Element, tag: str) -> str | None:
    found = node.find(tag)
    return found.text if found is not None else None


def parse_feed(source: str, xml: str) -> list[NewsItem]:
    """Parse one RSS document. Malformed XML yields nothing rather than raising."""
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError as exc:
        log.warning("news.feed_unparseable", source=source, error=str(exc))
        return []

    items: list[NewsItem] = []
    for node in root.iter("item"):
        title = _clean(_text(node, "title"))
        link = _canonical(_text(node, "link") or "")
        if not title or not link:
            continue
        summary = _clean(_text(node, "description")) or None
        items.append(
            NewsItem(
                source=source,
                url=link,
                title=title,
                summary=summary,
                published_at=_published(_text(node, "pubDate")),
                # The canonical URL alone is not enough: some feeds reuse a live
                # "markets today" URL whose headline changes through the day.
                raw_hash=hashlib.sha256(f"{link}|{title.lower()}".encode()).hexdigest(),
            )
        )
    return items


def fetch_all(feeds: tuple[tuple[str, str], ...] = FEEDS) -> list[NewsItem]:
    """Fetch every feed. One failing source never stops the others."""
    out: list[NewsItem] = []
    with httpx.Client(timeout=20, headers={"User-Agent": _UA}, follow_redirects=True) as client:
        for source, url in feeds:
            try:
                resp = client.get(url)
                if resp.status_code != 200:
                    log.warning("news.feed_failed", source=source, status=resp.status_code)
                    continue
                out.extend(parse_feed(source, resp.text))
            except httpx.HTTPError as exc:
                log.warning("news.feed_error", source=source, error=str(exc))

    # Oldest first, so a run that is interrupted leaves the newest still to come
    # rather than a hole in the middle.
    out.sort(key=lambda i: i.published_at)
    return out
