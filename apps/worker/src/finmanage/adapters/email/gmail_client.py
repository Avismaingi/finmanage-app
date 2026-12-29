"""Gmail read client — fetch bank-alert emails via the Gmail REST API.

Direct httpx (no google SDK): refresh the access token from the stored refresh
token, list message ids matching a sender query, fetch each and normalise it to
an EmailMessage the parsers understand. gmail.readonly only — never writes,
never stores full bodies beyond the parse.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from .base import EmailMessage

_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
_GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"

# Senders for the banks/cards we parse. Broad on purpose — the parser registry's
# matches() is the precise gate; this just limits how much we fetch.
#
# Gmail's from: matches whole TOKENS of the address, not substrings: "axisbank"
# does NOT match `cc.statements@axis.bank.in`, and "axis" does NOT match
# `cc.statements@axisbank.com` (verified against a live mailbox: 10 messages vs
# 5). Indian banks migrated to `.bank.in` during 2026 and that re-tokenised their
# domains, so each affected bank needs BOTH spellings listed — dropping the old
# one loses all the history, keeping only the old one loses everything since the
# migration. Never pin a TLD here.
BANK_SENDERS = (
    "hdfcbank",  # one token across hdfcbank.net / .com / .bank.in
    "alerts.sbi",  # covers alerts.sbi.co.in and alerts.sbi.bank.in
    "sbicard",
    "bankofbaroda",
    "barodamail",
    "icicibank",  # pre-migration
    "icici",  # post-migration (icici.bank.in)
    "axisbank",  # pre-migration
    "axis",  # post-migration (axis.bank.in)
)


class GmailClientError(RuntimeError):
    pass


def _access_token(client_id: str, client_secret: str, refresh_token: str) -> str:
    with httpx.Client(timeout=15) as client:
        resp = client.post(
            _TOKEN_ENDPOINT,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
    if resp.status_code != 200:
        raise GmailClientError(f"token refresh failed: {resp.status_code} {resp.text[:200]}")
    token = resp.json().get("access_token")
    if not token:
        raise GmailClientError("no access_token in refresh response")
    return str(token)


# Words that appear in transaction alerts (subject or body) but not in the bulk of
# marketing/statement mail. Gmail searches these across subject+body, so a body-only
# match still lands. Keeps the fetch small and high-signal.
_TXN_KEYWORDS = ("debited", "credited", "spent", "purchase", '"transaction of"')


def _build_query(newer_than_days: int) -> str:
    senders = " OR ".join(f"from:{d}" for d in BANK_SENDERS)
    keywords = " OR ".join(_TXN_KEYWORDS)
    return f"({senders}) ({keywords}) newer_than:{newer_than_days}d"


def _decode_body(payload: dict[str, Any]) -> str:
    """Walk the MIME tree for the text/plain part (fall back to text/html stripped)."""

    def walk(part: dict[str, Any]) -> str | None:
        mime = part.get("mimeType", "")
        body = part.get("body", {})
        data = body.get("data")
        if mime == "text/plain" and data:
            return _b64(data)
        for sub in part.get("parts", []) or []:
            found = walk(sub)
            if found:
                return found
        if mime == "text/html" and data:  # last resort — crude tag strip
            import re

            return re.sub(r"<[^>]+>", " ", _b64(data))
        return None

    return (walk(payload) or "").strip()


def _b64(data: str) -> str:
    return base64.urlsafe_b64decode(data.encode() + b"==").decode("utf-8", errors="replace")


def _header(headers: list[dict[str, str]], name: str) -> str:
    for h in headers:
        if h.get("name", "").lower() == name.lower():
            return str(h.get("value", ""))
    return ""


@dataclass(frozen=True, slots=True)
class HistoryResult:
    """Message ids added since a history point, and where to resume next time."""

    message_ids: list[str]
    history_id: str | None
    #: True when Gmail could not serve the cursor and a dated re-scan is required.
    expired: bool = False


def fetch_history_ids(
    *,
    client_id: str,
    client_secret: str,
    refresh_token: str,
    start_history_id: str,
) -> HistoryResult:
    """Message ids added to the mailbox since ``start_history_id``.

    Gmail's history is a change log, so this asks "what is new" rather than
    re-listing a rolling 90-day window every run. It is bounded by the mailbox's
    activity instead of its size.

    Gmail keeps history for a limited period (typically about a week) and returns
    404 once a cursor falls off the end — a caller that has not synced recently,
    which is the norm for a weekly-expiring Testing-mode token. That is reported as
    ``expired`` rather than raised, because the correct response is a full dated
    scan, not a failure: losing a week of transactions to a stale cursor would be
    far worse than re-reading some messages.

    No sender filter: ``history.list`` does not accept a query, so filtering stays
    where it already is — the parser registry's ``matches()``.
    """
    access = _access_token(client_id, client_secret, refresh_token)
    headers = {"Authorization": f"Bearer {access}"}
    ids: list[str] = []
    newest = start_history_id

    with httpx.Client(timeout=20, headers=headers) as client:
        page_token: str | None = None
        while True:
            params = {
                "startHistoryId": start_history_id,
                "historyTypes": "messageAdded",
                "maxResults": "500",
            }
            if page_token:
                params["pageToken"] = page_token
            resp = client.get(f"{_GMAIL_BASE}/history", params=params)
            if resp.status_code == 404:
                return HistoryResult(message_ids=[], history_id=None, expired=True)
            if resp.status_code != 200:
                raise GmailClientError(f"history failed: {resp.status_code} {resp.text[:200]}")
            data = resp.json()
            for record in data.get("history", []):
                for added in record.get("messagesAdded", []):
                    mid = added.get("message", {}).get("id")
                    if mid:
                        ids.append(mid)
            newest = data.get("historyId", newest)
            page_token = data.get("nextPageToken")
            if not page_token:
                break

    # Gmail can repeat an id across history records; order is not meaningful here
    # because ingestion sorts by the message's own date.
    return HistoryResult(message_ids=list(dict.fromkeys(ids)), history_id=newest)


def current_history_id(*, client_id: str, client_secret: str, refresh_token: str) -> str | None:
    """The mailbox's current history cursor, for seeding the first incremental run."""
    access = _access_token(client_id, client_secret, refresh_token)
    with httpx.Client(timeout=20, headers={"Authorization": f"Bearer {access}"}) as client:
        resp = client.get(f"{_GMAIL_BASE}/profile")
        if resp.status_code != 200:
            return None
        value = resp.json().get("historyId")
        return str(value) if value is not None else None


def fetch_messages_by_id(
    *, client_id: str, client_secret: str, refresh_token: str, message_ids: list[str]
) -> list[EmailMessage]:
    """Hydrate specific message ids into EmailMessages, oldest-first."""
    access = _access_token(client_id, client_secret, refresh_token)
    headers = {"Authorization": f"Bearer {access}"}
    messages: list[EmailMessage] = []
    with httpx.Client(timeout=20, headers=headers) as client:
        for mid in message_ids:
            resp = client.get(f"{_GMAIL_BASE}/messages/{mid}", params={"format": "full"})
            if resp.status_code != 200:
                continue
            msg = resp.json()
            payload = msg.get("payload", {})
            hdrs = payload.get("headers", [])
            messages.append(
                EmailMessage(
                    from_addr=_header(hdrs, "From"),
                    subject=_header(hdrs, "Subject"),
                    body_text=_decode_body(payload),
                    message_id=mid,
                    received_at=datetime.fromtimestamp(
                        int(msg.get("internalDate", "0")) / 1000, tz=UTC
                    ),
                )
            )
    messages.sort(key=lambda m: m.received_at)
    return messages


def fetch_bank_emails(
    *,
    client_id: str,
    client_secret: str,
    refresh_token: str,
    newer_than_days: int = 90,
    max_messages: int = 200,
) -> list[EmailMessage]:
    """Fetch recent bank-alert emails. Returns them oldest-first so ingestion
    processes an alert before the statement that later confirms it."""
    access = _access_token(client_id, client_secret, refresh_token)
    headers = {"Authorization": f"Bearer {access}"}
    query = _build_query(newer_than_days)

    ids: list[str] = []
    with httpx.Client(timeout=20, headers=headers) as client:
        page_token: str | None = None
        while len(ids) < max_messages:
            params = {"q": query, "maxResults": "100"}
            if page_token:
                params["pageToken"] = page_token
            resp = client.get(f"{_GMAIL_BASE}/messages", params=params)
            if resp.status_code != 200:
                raise GmailClientError(f"list failed: {resp.status_code} {resp.text[:200]}")
            data = resp.json()
            ids.extend(m["id"] for m in data.get("messages", []))
            page_token = data.get("nextPageToken")
            if not page_token:
                break

        messages: list[EmailMessage] = []
        for mid in ids[:max_messages]:
            resp = client.get(f"{_GMAIL_BASE}/messages/{mid}", params={"format": "full"})
            if resp.status_code != 200:
                continue
            msg = resp.json()
            payload = msg.get("payload", {})
            hdrs = payload.get("headers", [])
            internal_ms = int(msg.get("internalDate", "0"))
            messages.append(
                EmailMessage(
                    from_addr=_header(hdrs, "From"),
                    subject=_header(hdrs, "Subject"),
                    body_text=_decode_body(payload),
                    message_id=mid,
                    received_at=datetime.fromtimestamp(internal_ms / 1000, tz=UTC),
                )
            )

    messages.sort(key=lambda m: m.received_at)
    return messages
