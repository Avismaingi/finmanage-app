"""Scheduled spend sync — runs a few times a day (scheduler.py).

For every user with a connected email account, pull recent card/bank alert emails
and any new statement PDFs. Per-user failures (expired Gmail token, missing
statement password) are logged and skipped, never fatal to the batch.

Uses a short email window (alerts arrive continuously) but the statement job's own
default window, since statements are monthly and sparse.
"""

from __future__ import annotations

import structlog

from finmanage.adapters.email.gmail_client import GmailClientError
from finmanage.db.session import raw_connection
from finmanage.jobs.ingest_email import ingest_for_user
from finmanage.jobs.ingest_statements import ingest_statements_for_user

log = structlog.get_logger()


def run() -> None:
    with raw_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "select user_id from accounts "
            "where vendor = 'google' and kind = 'email' and status <> 'disconnected'"
        )
        user_ids = [str(r[0]) for r in cur.fetchall()]

    for user_id in user_ids:
        try:
            summary = ingest_for_user(user_id, newer_than_days=45)
            log.info(
                "sync_spend.email_ok",
                user_id=user_id,
                matched=summary.emails_matched,
                parsed=summary.parsed_txns,
                decisions=summary.decisions,
            )
        except GmailClientError as exc:
            log.info("sync_spend.email_reconnect", user_id=user_id, error=str(exc))
            continue  # token expired — no point trying statements with the same token
        except Exception as exc:
            log.warning("sync_spend.email_failed", user_id=user_id, error=str(exc))

        try:
            stmt = ingest_statements_for_user(user_id)
            log.info(
                "sync_spend.statements_ok",
                user_id=user_id,
                parsed=stmt.parsed_txns,
                needs_password=stmt.needs_password,
                decisions=stmt.decisions,
            )
        except GmailClientError as exc:
            log.info("sync_spend.statements_reconnect", user_id=user_id, error=str(exc))
        except Exception as exc:
            log.warning("sync_spend.statements_failed", user_id=user_id, error=str(exc))
