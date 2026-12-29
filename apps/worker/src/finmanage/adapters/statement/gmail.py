"""Fetch bank e-statement PDF attachments from Gmail.

Separate from the email client's ``fetch_bank_emails`` (which decodes bodies for
alert parsing) — statements are about the *attachment*. Reuses the same token
refresh and gmail.readonly scope; downloads each PDF part via the attachments
endpoint and returns a StatementDoc per file.
"""

from __future__ import annotations

import base64
from datetime import UTC, datetime
from typing import Any

import httpx

from finmanage.adapters.email.gmail_client import GmailClientError, _access_token

from .base import StatementDoc

_GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"

# Senders whose statements we can parse. Broad on purpose; the parser registry's
# matches() is the precise gate.
#
# Gmail's from: matches whole TOKENS of the address, not substrings: "axisbank"
# does NOT match `cc.statements@axis.bank.in`, and "axis" does NOT match
# `cc.statements@axisbank.com` (verified against a live mailbox: 10 messages vs
# 5). Indian banks migrated to `.bank.in` during 2026 and that re-tokenised their
# domains, so each affected bank needs BOTH spellings listed — dropping the old
# one loses all the history, keeping only the old one loses everything since the
# migration. Never pin a TLD here.
#
# Missing the new domains silently dropped 7 SBI, 6 ICICI and 2 Axis months with
# no error anywhere, which is why those accounts looked frozen in the UI.
STATEMENT_SENDERS = (
    "bankofbaroda",
    "barodamail",
    "alerts.sbi",  # covers alerts.sbi.co.in and alerts.sbi.bank.in
    "sbicard",
    "hdfcbank",  # one token across hdfcbank.net / .com / .bank.in
    "icicibank",  # pre-migration
    "icici",  # post-migration (icici.bank.in)
    "axisbank",  # pre-migration
    "axis",  # post-migration (axis.bank.in)
)


def _header(headers: list[dict[str, str]], name: str) -> str:
    for h in headers:
        if h.get("name", "").lower() == name.lower():
            return str(h.get("value", ""))
    return ""


def _pdf_parts(payload: dict[str, Any]) -> list[tuple[str, str]]:
    """(filename, attachmentId) for every PDF attachment in the MIME tree."""
    found: list[tuple[str, str]] = []

    def walk(part: dict[str, Any]) -> None:
        filename = part.get("filename", "") or ""
        mime = part.get("mimeType", "")
        att_id = part.get("body", {}).get("attachmentId")
        if att_id and (filename.lower().endswith(".pdf") or mime == "application/pdf"):
            found.append((filename, att_id))
        for sub in part.get("parts", []) or []:
            walk(sub)

    walk(payload)
    return found


def fetch_statement_pdfs(
    *,
    client_id: str,
    client_secret: str,
    refresh_token: str,
    newer_than_days: int = 400,
    max_messages: int = 500,
) -> list[StatementDoc]:
    """Fetch recent statement-PDF attachments from the known bank senders."""
    access = _access_token(client_id, client_secret, refresh_token)
    headers = {"Authorization": f"Bearer {access}"}
    senders = " OR ".join(f"from:{d}" for d in STATEMENT_SENDERS)
    query = f"({senders}) has:attachment newer_than:{newer_than_days}d"

    docs: list[StatementDoc] = []
    with httpx.Client(timeout=30, headers=headers) as client:
        ids: list[str] = []
        page_token: str | None = None
        while len(ids) < max_messages:
            params = {"q": query, "maxResults": "50"}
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

        for mid in ids[:max_messages]:
            resp = client.get(f"{_GMAIL_BASE}/messages/{mid}", params={"format": "full"})
            if resp.status_code != 200:
                continue
            msg = resp.json()
            payload = msg.get("payload", {})
            hdrs = payload.get("headers", [])
            received = datetime.fromtimestamp(int(msg.get("internalDate", "0")) / 1000, tz=UTC)
            for filename, att_id in _pdf_parts(payload):
                att = client.get(f"{_GMAIL_BASE}/messages/{mid}/attachments/{att_id}")
                if att.status_code != 200:
                    continue
                raw = base64.urlsafe_b64decode(att.json().get("data", "") + "==")
                docs.append(
                    StatementDoc(
                        from_addr=_header(hdrs, "From"),
                        subject=_header(hdrs, "Subject"),
                        pdf_bytes=raw,
                        filename=filename,
                        message_id=mid,
                        received_at=received,
                    )
                )

    docs.sort(key=lambda d: d.received_at)
    return docs
