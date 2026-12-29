"""Email ingestion — fetch bank alerts, parse, persist through the reconcile core.

For each connected 'email' account: refresh its token, pull recent bank alerts,
run each through the parser registry, and persist. A card/bank the alert names for
the first time is auto-created (kind=credit_card, vendor=bank, external_id=last4)
so the transaction has somewhere to attach — no manual card-linking step.

Returns a summary so a manual trigger can report what happened; also the entry
point for a future scheduled job.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import structlog

from finmanage.adapters.email.gmail_client import (
    GmailClientError,
    current_history_id,
    fetch_bank_emails,
    fetch_history_ids,
    fetch_messages_by_id,
)
from finmanage.adapters.email.registry import parse_email
from finmanage.config import get_settings
from finmanage.crypto import CredentialCipher
from finmanage.db.queries import load_latest_credential, upsert_account
from finmanage.db.session import raw_connection
from finmanage.spend.models import TxnSource
from finmanage.spend.persist import persist_parsed, resolve_account

log = structlog.get_logger()


@dataclass(slots=True)
class IngestSummary:
    emails_fetched: int = 0
    emails_matched: int = 0  # a parser recognised the sender/shape
    parsed_txns: int = 0
    unmapped: int = 0  # parsed but no last4 to attribute
    #: True when this run asked Gmail only for what changed, rather than re-scanning.
    incremental: bool = False
    decisions: dict[str, int] = field(default_factory=dict)

    def bump(self, action: str) -> None:
        self.decisions[action] = self.decisions.get(action, 0) + 1


def ingest_for_user(user_id: str, *, newer_than_days: int = 365) -> IngestSummary:
    """Fetch, parse and persist this user's bank alerts.

    ``newer_than_days`` defaults to a year so the first backfill reaches older
    transaction alerts (real card alerts are sparse — a few a month); the
    scheduled job can pass a shorter window once history is imported.
    """
    settings = get_settings()
    cipher = CredentialCipher.from_env()
    summary = IngestSummary()

    with raw_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "select id from accounts "
            "where user_id = %s and vendor = 'google' and kind = 'email' limit 1",
            (user_id,),
        )
        row = cur.fetchone()
        if row is None:
            raise ValueError("no email account connected")
        email_account_id = str(row[0])
        refresh_token = load_latest_credential(cur, account_id=email_account_id, cipher=cipher)
        cur.execute("select gmail_history_id from accounts where id = %s", (email_account_id,))
        cursor_row = cur.fetchone()
        history_cursor = str(cursor_row[0]) if cursor_row and cursor_row[0] else None

    if refresh_token is None:
        # Testing-mode refresh tokens expire after 7 days — surface as a reconnect.
        raise GmailClientError("email token expired — reconnect required")

    token = refresh_token.decode()

    # Incremental where possible: ask Gmail what arrived since our cursor instead
    # of re-listing a rolling window whose cost scales with the mailbox. Falling
    # back to the dated scan is a normal path — Gmail expires history after about
    # a week, and this token is Testing-mode and reconnected roughly that often.
    emails = []
    next_cursor: str | None = None
    if history_cursor:
        history = fetch_history_ids(
            client_id=settings.google_client_id,
            client_secret=settings.google_client_secret,
            refresh_token=token,
            start_history_id=history_cursor,
        )
        if history.expired:
            log.info("ingest_email.history_expired", user_id=user_id, cursor=history_cursor)
        else:
            summary.incremental = True
            next_cursor = history.history_id
            emails = fetch_messages_by_id(
                client_id=settings.google_client_id,
                client_secret=settings.google_client_secret,
                refresh_token=token,
                message_ids=history.message_ids,
            )

    if not summary.incremental:
        emails = fetch_bank_emails(
            client_id=settings.google_client_id,
            client_secret=settings.google_client_secret,
            refresh_token=token,
            newer_than_days=newer_than_days,
        )
        # Seed the cursor from the mailbox's current position. Read *after* the
        # scan, never before: anything that lands mid-scan would otherwise sit
        # before the cursor and never be fetched again.
        next_cursor = current_history_id(
            client_id=settings.google_client_id,
            client_secret=settings.google_client_secret,
            refresh_token=token,
        )
    summary.emails_fetched = len(emails)

    with raw_connection() as conn, conn.cursor() as cur:
        for msg in emails:
            vendor, txns = parse_email(msg)
            if vendor is None or not txns:
                continue
            summary.emails_matched += 1
            for parsed in txns:
                summary.parsed_txns += 1
                account_id = resolve_account(
                    cur, user_id=user_id, vendor=vendor, last4=parsed.last4
                )
                if account_id is None:
                    if parsed.last4 is None:
                        summary.unmapped += 1
                        continue
                    # Auto-link: first time we see this card/account, create it. The
                    # parser says which kind (a card alert vs a bank A/c alert), so a
                    # transfer doesn't get mislabelled as a credit card.
                    kind = parsed.account_kind
                    prefix = "A/c" if kind == "bank" else "card"
                    account_id = upsert_account(
                        cur,
                        user_id=user_id,
                        vendor=vendor,
                        kind=kind,
                        display_name=f"{vendor.upper()} {prefix} ··{parsed.last4}",
                        external_id=parsed.last4,
                    )
                decision = persist_parsed(
                    cur,
                    account_id=account_id,
                    parsed=parsed,
                    source=TxnSource.EMAIL_ALERT,
                    source_ref=msg.message_id,
                    user_id=user_id,
                )
                summary.bump(decision.action)

    # Advance the cursor only after everything above committed: a cursor saved
    # ahead of a failed parse would skip those messages forever.
    if next_cursor:
        with raw_connection() as conn, conn.cursor() as cur:
            cur.execute(
                "update accounts set gmail_history_id = %s where id = %s",
                (next_cursor, email_account_id),
            )

    log.info(
        "ingest_email.done",
        user_id=user_id,
        incremental=summary.incremental,
        fetched=summary.emails_fetched,
        matched=summary.emails_matched,
        parsed=summary.parsed_txns,
        decisions=summary.decisions,
    )
    return summary
