"""Raw-SQL helpers for accounts/credentials/holdings — the worker is the only writer
of these tables (see docs/IMPLEMENTATION_PLAN.md §3). Plain psycopg, not an ORM: these
are small, well-defined upserts, and a full model layer isn't warranted yet.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

import psycopg

from finmanage.adapters.broker.base import Holding, SipCommitment
from finmanage.crypto import CredentialCipher, Envelope


def upsert_account(
    cur: psycopg.Cursor,
    *,
    user_id: str,
    vendor: str,
    kind: str,
    display_name: str,
    external_id: str,
) -> str:
    cur.execute(
        """
        insert into accounts
            (user_id, vendor, kind, display_name, external_id, status, last_synced_at)
        values (%s, %s, %s, %s, %s, 'connected', now())
        on conflict (user_id, vendor, external_id)
        do update set status = 'connected', last_synced_at = now(),
                      display_name = excluded.display_name
        returning id
        """,
        (user_id, vendor, kind, display_name, external_id),
    )
    row = cur.fetchone()
    assert row is not None
    return str(row[0])


def store_credential(
    cur: psycopg.Cursor,
    *,
    account_id: str,
    cipher: CredentialCipher,
    plaintext: bytes,
    expires_at: datetime,
) -> None:
    """Appends a new credential row (history, not overwrite) — see load_latest_credential."""
    aad = account_id.encode()
    env = cipher.encrypt(plaintext, aad=aad)
    cur.execute(
        """insert into credentials (account_id, ciphertext, nonce, key_version, expires_at)
           values (%s, %s, %s, %s, %s)""",
        (account_id, env.ciphertext, env.nonce, env.key_version, expires_at),
    )


def load_latest_credential(
    cur: psycopg.Cursor, *, account_id: str, cipher: CredentialCipher
) -> bytes | None:
    """None if there's no credential, or the latest one is past its expiry — the caller
    should treat that as 'needs reconnect', never attempt to use a stale token."""
    cur.execute(
        """select ciphertext, nonce, key_version, expires_at from credentials
           where account_id = %s order by created_at desc limit 1""",
        (account_id,),
    )
    row = cur.fetchone()
    if row is None:
        return None
    ciphertext, nonce, key_version, expires_at = row
    if expires_at is not None and expires_at <= datetime.now(UTC):
        return None
    aad = account_id.encode()
    return cipher.decrypt(Envelope(bytes(ciphertext), bytes(nonce), key_version), aad=aad)


def mark_account_stale(cur: psycopg.Cursor, *, account_id: str) -> None:
    cur.execute("update accounts set status = 'stale' where id = %s", (account_id,))


def _statement_aad(user_id: str, vendor: str) -> bytes:
    # Binds the ciphertext to this user+bank so a row can't be reused elsewhere.
    return f"{user_id}:{vendor}:statement".encode()


def store_statement_secret(
    cur: psycopg.Cursor,
    *,
    user_id: str,
    vendor: str,
    cipher: CredentialCipher,
    password: str,
) -> None:
    """Upsert the encrypted e-statement PDF password for (user, bank). One row per
    pair — a re-entry replaces the old one (unlike credentials, there's no history
    to keep for a password the user can just retype)."""
    env = cipher.encrypt(password.encode(), aad=_statement_aad(user_id, vendor))
    cur.execute(
        """insert into statement_secrets (user_id, vendor, ciphertext, nonce, key_version)
           values (%s, %s, %s, %s, %s)
           on conflict (user_id, vendor) do update
             set ciphertext = excluded.ciphertext, nonce = excluded.nonce,
                 key_version = excluded.key_version, updated_at = now()""",
        (user_id, vendor, env.ciphertext, env.nonce, env.key_version),
    )


def load_statement_secret(
    cur: psycopg.Cursor, *, user_id: str, vendor: str, cipher: CredentialCipher
) -> str | None:
    """The decrypted statement password for (user, bank), or None if not set."""
    cur.execute(
        "select ciphertext, nonce, key_version from statement_secrets "
        "where user_id = %s and vendor = %s",
        (user_id, vendor),
    )
    row = cur.fetchone()
    if row is None:
        return None
    ciphertext, nonce, key_version = row
    plaintext = cipher.decrypt(
        Envelope(bytes(ciphertext), bytes(nonce), key_version),
        aad=_statement_aad(user_id, vendor),
    )
    return plaintext.decode()


def list_statement_vendors(cur: psycopg.Cursor, *, user_id: str) -> list[str]:
    """Banks the user has a stored statement password for."""
    cur.execute("select vendor from statement_secrets where user_id = %s", (user_id,))
    return [str(r[0]) for r in cur.fetchall()]


def upsert_card_statement(
    cur: psycopg.Cursor,
    *,
    account_id: str,
    period_start: object,
    period_end: object,
    total_due: object,
    min_due: object,
    due_date: object,
    pdf_ref: str | None,
) -> str:
    """Insert/refresh the billing summary for one statement (keyed by account +
    period_end), returning its id so transactions can link to it via statement_id."""
    cur.execute(
        "select id from card_statements "
        "where account_id = %s and period_end is not distinct from %s",
        (account_id, period_end),
    )
    row = cur.fetchone()
    if row is not None:
        sid = str(row[0])
        cur.execute(
            """update card_statements
                 set period_start = %s, total_due = %s, min_due = %s, due_date = %s, pdf_ref = %s
               where id = %s""",
            (period_start, total_due, min_due, due_date, pdf_ref, sid),
        )
        return sid
    cur.execute(
        """insert into card_statements
             (account_id, period_start, period_end, total_due, min_due, due_date, pdf_ref)
           values (%s, %s, %s, %s, %s, %s, %s) returning id""",
        (account_id, period_start, period_end, total_due, min_due, due_date, pdf_ref),
    )
    inserted = cur.fetchone()
    assert inserted is not None
    return str(inserted[0])


def resolve_system_category(cur: psycopg.Cursor, name: str) -> str:
    """Get (or lazily create) the shared system category with this name, returning
    its id. System categories have user_id null + is_system true, so they're shared
    and world-readable under RLS."""
    cur.execute(
        "select id from categories where name = %s and is_system and user_id is null limit 1",
        (name,),
    )
    row = cur.fetchone()
    if row is not None:
        return str(row[0])
    cur.execute(
        "insert into categories (user_id, name, is_system) values (null, %s, true) returning id",
        (name,),
    )
    inserted = cur.fetchone()
    assert inserted is not None  # a RETURNING insert always yields a row
    return str(inserted[0])


def _get_or_create_instrument(cur: psycopg.Cursor, h: Holding) -> str:
    if h.isin:
        cur.execute("select id from instruments where isin = %s", (h.isin,))
    else:
        cur.execute(
            "select id from instruments where symbol = %s and exchange is not distinct from %s",
            (h.symbol, h.exchange),
        )
    row = cur.fetchone()
    if row is not None:
        # Backfill a better display name / kind if we learned one since (e.g. an
        # equity row first created from a bare symbol, later matched to a fund).
        cur.execute(
            """update instruments set name = coalesce(%s, name), kind = %s::instrument_kind
               where id = %s""",
            (h.name, h.kind, row[0]),
        )
        return str(row[0])
    cur.execute(
        """insert into instruments (isin, symbol, exchange, name, kind)
           values (%s, %s, %s, %s, %s::instrument_kind) returning id""",
        (h.isin, h.symbol, h.exchange, h.name or h.symbol, h.kind),
    )
    row = cur.fetchone()
    assert row is not None
    return str(row[0])


def sync_account_holdings(
    cur: psycopg.Cursor, *, account_id: str, holdings: list[Holding], as_of: date | None = None
) -> int:
    """Upserts one holdings_snapshots row per instrument for `as_of` (default: today).
    Reused by both the connect-now flow and the scheduled daily sync job."""
    as_of = as_of or date.today()
    for h in holdings:
        instrument_id = _get_or_create_instrument(cur, h)
        ltp = h.last_price or h.avg_price
        market_value = ltp * h.qty
        unrealised_pnl = (ltp - h.avg_price) * h.qty
        # Kite returns previous close on the same payload, so day-change needs no
        # external price source. None when close_price is absent — never fake it as 0.
        day_change = (ltp - h.close_price) * h.qty if h.close_price else None
        cur.execute(
            """
            insert into holdings_snapshots
                (account_id, instrument_id, as_of_date, qty, avg_price, ltp,
                 close_price, market_value, unrealised_pnl, day_change, source)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'kite')
            on conflict (account_id, instrument_id, as_of_date)
            do update set qty = excluded.qty, avg_price = excluded.avg_price,
                          ltp = excluded.ltp, close_price = excluded.close_price,
                          market_value = excluded.market_value,
                          unrealised_pnl = excluded.unrealised_pnl,
                          day_change = excluded.day_change
            """,
            (
                account_id,
                instrument_id,
                as_of,
                h.qty,
                h.avg_price,
                h.last_price,
                h.close_price,
                market_value,
                unrealised_pnl,
                day_change,
            ),
        )
    return len(holdings)


def set_account_display_name(cur: psycopg.Cursor, *, account_id: str, name: str) -> None:
    cur.execute("update accounts set display_name = %s where id = %s", (name, account_id))


def sync_sips(cur: psycopg.Cursor, *, account_id: str, sips: list[SipCommitment]) -> int:
    """Replace-in-place the account's SIPs. Cancelled SIPs stop appearing in the broker
    feed, so anything not in this batch is deleted rather than left as a stale row."""
    seen: list[str] = []
    for s in sips:
        seen.append(s.external_id)
        cur.execute("select id from instruments where symbol = %s limit 1", (s.symbol,))
        row = cur.fetchone()
        instrument_id = row[0] if row else None
        cur.execute(
            """
            insert into sips (account_id, external_id, instrument_id, symbol, name,
                              amount, frequency, next_instalment, status)
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (account_id, external_id) do update set
                instrument_id = excluded.instrument_id, symbol = excluded.symbol,
                name = excluded.name, amount = excluded.amount,
                frequency = excluded.frequency, next_instalment = excluded.next_instalment,
                status = excluded.status
            """,
            (
                account_id,
                s.external_id,
                instrument_id,
                s.symbol,
                s.name,
                s.amount,
                s.frequency,
                s.next_instalment,
                s.status,
            ),
        )
    if seen:
        cur.execute(
            "delete from sips where account_id = %s and external_id <> all(%s)",
            (account_id, seen),
        )
    else:
        cur.execute("delete from sips where account_id = %s", (account_id,))
    return len(sips)


def set_cash_balance(
    cur: psycopg.Cursor,
    *,
    account_id: str,
    amount: float,
    as_of: date | None = None,
    segment: str = "equity",
) -> None:
    as_of = as_of or date.today()
    cur.execute(
        """insert into cash_balances (account_id, as_of_date, amount, segment)
           values (%s, %s, %s, %s)
           on conflict (account_id, as_of_date, segment)
           do update set amount = excluded.amount""",
        (account_id, as_of, amount, segment),
    )


def load_merchant_rule_category(
    cur: psycopg.Cursor, *, user_id: str, merchant_key: str
) -> str | None:
    """The category a user rule assigns to this merchant, or None.

    Learned from the user correcting a category in the UI, keyed on the same
    ``merchant_key`` reconciliation uses — so a rule taught by "ZOMATO" also
    matches the statement's "ZOMATONEW DELHI". Consulted *before* the keyword
    categoriser, which is what makes a correction stick instead of being
    re-guessed on the next sync.
    """
    cur.execute(
        "select category_id from merchant_rules "
        "where user_id = %s and merchant_key = %s and category_id is not null "
        "order by priority limit 1",
        (user_id, merchant_key),
    )
    row = cur.fetchone()
    return str(row[0]) if row else None
