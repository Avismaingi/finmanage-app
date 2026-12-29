"""NSE corporate announcements for held tickers (P4-2).

Company filings — board meetings, results, capacity additions, credit-rating
changes. Higher signal than market commentary: this is the company telling the
exchange something, and every record carries the **exact NSE symbol**, so these
need no name matching at all. A match here is identity, not inference.

NSE's API rejects a bare request (no cookies → connection reset, not even a 403).
It serves fine once a session cookie has been picked up from the page a browser
would have loaded first, which is what :func:`_session` does. That makes this the
most fragile source in the app — NSE can change the handshake without notice — so
every failure path returns an empty list and logs, never raises. Losing today's
filings must not take the rest of the news run down with it.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx
import structlog

log = structlog.get_logger()

_BASE = "https://www.nseindia.com"
_LANDING = f"{_BASE}/companies-listing/corporate-filings-announcements"
_API = f"{_BASE}/api/corporate-announcements?index=equities"

#: NSE serves browsers. A default client agent gets nothing at all.
_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    ),
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": _LANDING,
}

_TAGS = re.compile(r"<[^>]+>")


@dataclass(frozen=True, slots=True)
class Announcement:
    symbol: str
    company: str
    subject: str
    body: str | None
    url: str
    published_at: datetime


def _parse_dt(raw: str | None) -> datetime:
    """ "14-Sep-2026 21:13:09" → aware datetime, falling back to now."""
    if raw:
        try:
            return datetime.strptime(raw.strip(), "%d-%b-%Y %H:%M:%S").replace(tzinfo=UTC)
        except ValueError:
            pass
    return datetime.now(UTC)


def _clean(text: str | None) -> str:
    return " ".join(html.unescape(_TAGS.sub(" ", text or "")).split())


def fetch_announcements(symbols: frozenset[str]) -> list[Announcement]:
    """Recent filings, filtered to the tickers given.

    The endpoint returns the market's latest filings rather than accepting a
    symbol filter, so the narrowing happens here. ``symbols`` empty means the
    caller holds no NSE equity and there is nothing to ask for.
    """
    if not symbols:
        return []

    wanted = {s.strip().upper() for s in symbols}
    try:
        with httpx.Client(timeout=20, headers=_HEADERS, follow_redirects=True) as client:
            # Load the page a browser would, purely to collect the session cookie
            # the API requires. Its body is discarded.
            client.get(_LANDING)
            resp = client.get(_API)
            if resp.status_code != 200:
                log.warning("news.nse_failed", status=resp.status_code)
                return []
            records = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        # ValueError covers a non-JSON body, which is how NSE serves a block page.
        log.warning("news.nse_error", error=str(exc))
        return []

    out: list[Announcement] = []
    for r in records if isinstance(records, list) else []:
        symbol = str(r.get("symbol") or "").strip().upper()
        if symbol not in wanted:
            continue
        subject = _clean(r.get("desc")) or "Corporate announcement"
        out.append(
            Announcement(
                symbol=symbol,
                company=_clean(r.get("sm_name")) or symbol,
                subject=subject,
                body=_clean(r.get("attchmntText")) or None,
                # The filing PDF itself, when there is one; otherwise the listing page.
                url=str(r.get("attchmntFile") or _LANDING),
                published_at=_parse_dt(r.get("an_dt")),
            )
        )
    out.sort(key=lambda a: a.published_at)
    return out
