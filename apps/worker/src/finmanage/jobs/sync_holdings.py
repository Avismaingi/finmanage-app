"""Scheduled holdings sync — runs every 30 min during market hours (scheduler.py).

Iterates every connected Zerodha account, syncs with its stored token. An expired
token isn't an error: the account is marked stale (the reconnect banner picks that
up) and the last snapshot stays readable. See ROADMAP.md P1-6, PROJECT_PLAN.md §3.2.
"""

from __future__ import annotations

import structlog

from finmanage.adapters.broker.base import Credentials
from finmanage.adapters.broker.registry import get_broker_adapter
from finmanage.crypto import CredentialCipher
from finmanage.db.queries import load_latest_credential, mark_account_stale
from finmanage.db.session import raw_connection
from finmanage.jobs.sync import sync_account

log = structlog.get_logger()


def run() -> None:
    cipher = CredentialCipher.from_env()
    adapter = get_broker_adapter("zerodha")

    with raw_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "select id, external_id from accounts "
            "where vendor = 'zerodha' and status <> 'disconnected'"
        )
        accounts = [(str(r[0]), str(r[1])) for r in cur.fetchall()]

    for account_id, external_id in accounts:
        with raw_connection() as conn, conn.cursor() as cur:
            token = load_latest_credential(cur, account_id=account_id, cipher=cipher)
            if token is None:
                mark_account_stale(cur, account_id=account_id)
                log.info("sync_holdings.skip_stale", account_id=account_id)
                continue

        creds = Credentials(access_token=token.decode(), external_id=external_id)
        try:
            result = sync_account(adapter, creds, account_id)
            log.info(
                "sync_holdings.ok",
                account_id=account_id,
                holdings=result.holdings_count,
                sips=result.sips_count,
            )
        except Exception as exc:
            with raw_connection() as conn, conn.cursor() as cur:
                mark_account_stale(cur, account_id=account_id)
            log.warning("sync_holdings.failed", account_id=account_id, error=str(exc))
