"""Full account sync — holdings (equity + MF), SIPs, cash, and account name.

One function, three callers: the connect-now flow, the manual "sync now" action,
and the scheduled daily cron (scheduler.py). See ROADMAP.md Phase 1.
"""

from __future__ import annotations

from dataclasses import dataclass

from finmanage.adapters.broker.base import BrokerAdapter, Credentials
from finmanage.db.queries import (
    set_account_display_name,
    set_cash_balance,
    sync_account_holdings,
    sync_sips,
)
from finmanage.db.session import raw_connection


@dataclass(frozen=True, slots=True)
class SyncResult:
    holdings_count: int
    sips_count: int
    cash: float | None


def sync_account(adapter: BrokerAdapter, creds: Credentials, account_id: str) -> SyncResult:
    """Fetch the whole picture and persist it. Holdings are the one hard requirement —
    if they fail the caller should surface it. SIPs / cash / name are best-effort:
    a hiccup on any of those shouldn't sink an otherwise-good sync, so they're guarded
    individually and simply left as-is on failure."""
    holdings = adapter.fetch_holdings(creds) + adapter.fetch_mf_holdings(creds)

    sips = _safe(lambda: adapter.fetch_sips(creds), default=None)
    cash = _safe(lambda: adapter.fetch_cash(creds), default=None)
    name = _safe(lambda: adapter.fetch_profile_name(creds), default=None)

    with raw_connection() as conn, conn.cursor() as cur:
        holdings_count = sync_account_holdings(cur, account_id=account_id, holdings=holdings)
        sips_count = 0
        if sips is not None:
            sips_count = sync_sips(cur, account_id=account_id, sips=sips)
        if cash is not None:
            set_cash_balance(cur, account_id=account_id, amount=cash)
        if name:
            set_account_display_name(cur, account_id=account_id, name=name)
        cur.execute(
            "update accounts set status = 'connected', last_synced_at = now() where id = %s",
            (account_id,),
        )

    return SyncResult(holdings_count=holdings_count, sips_count=sips_count, cash=cash)


def _safe[T](fn: object, *, default: T) -> T:
    try:
        return fn()  # type: ignore[operator, no-any-return]
    except Exception:
        return default
