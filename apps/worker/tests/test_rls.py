"""RLS cross-user isolation (P0-4 acceptance).

Connects directly to Postgres and impersonates a user exactly the way
PostgREST does per-request: `set role authenticated` plus the same session
variables `auth.uid()` reads (confirmed against the live function definition —
`request.jwt.claim.sub`, falling back to `request.jwt.claims`). This exercises
the actual policies with no need for a running PostgREST/API layer or real
Supabase Auth signups.

Requires a local Postgres (`supabase start`) — skips cleanly if none is
reachable, so it never blocks a run on a machine without Docker.
"""

from __future__ import annotations

import json
import os
import uuid
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest

DB_URL = os.environ.get(
    "SUPABASE_DB_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
)


def _connect(**kwargs: Any) -> psycopg.Connection:
    return psycopg.connect(DB_URL, autocommit=True, connect_timeout=2, **kwargs)


@pytest.fixture()
def db_admin() -> Iterator[psycopg.Connection]:
    """Always postgres (superuser, bypasses RLS) — used only for fixture setup/teardown."""
    try:
        conn = _connect()
    except psycopg.OperationalError as exc:
        pytest.skip(f"no local Postgres reachable at {DB_URL}: {exc}")
    yield conn
    conn.close()


@pytest.fixture()
def two_users(db_admin: psycopg.Connection) -> Iterator[dict[str, Any]]:
    """Two throwaway auth.users rows, plus one accounts row owned by user A."""
    user_a, user_b, account_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

    with db_admin.cursor() as cur:
        for uid in (user_a, user_b):
            cur.execute(
                "insert into auth.users (id, email) values (%s, %s)",
                (uid, f"{uid}@test.local"),
            )
        cur.execute(
            """insert into public.accounts (id, user_id, vendor, kind, display_name)
               values (%s, %s, 'zerodha', 'broker', 'Test Account')""",
            (account_id, user_a),
        )

    yield {"a": user_a, "b": user_b, "account_id": account_id}

    with db_admin.cursor() as cur:
        cur.execute("delete from public.accounts where id = %s", (account_id,))
        cur.execute("delete from auth.users where id in (%s, %s)", (user_a, user_b))


def _connect_as(user_id: uuid.UUID) -> psycopg.Connection:
    """A connection impersonating one authenticated user, the way PostgREST would."""
    conn = _connect()
    with conn.cursor() as cur:
        cur.execute("set role authenticated")
        # Both forms populate auth.uid() per its actual definition; setting both
        # matches what PostgREST sends and removes any doubt about which it reads.
        cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (str(user_id),))
        cur.execute(
            "select set_config('request.jwt.claims', %s, false)",
            (json.dumps({"sub": str(user_id), "role": "authenticated"}),),
        )
    return conn


def test_user_cannot_read_another_users_account(two_users: dict[str, Any]) -> None:
    conn = _connect_as(two_users["b"])
    try:
        with conn.cursor() as cur:
            cur.execute("select id from public.accounts where id = %s", (two_users["account_id"],))
            rows = cur.fetchall()
    finally:
        conn.close()
    assert rows == [], "user B could read user A's account — RLS is not isolating users"


def test_owner_can_read_their_own_account(two_users: dict[str, Any]) -> None:
    conn = _connect_as(two_users["a"])
    try:
        with conn.cursor() as cur:
            cur.execute("select id from public.accounts where id = %s", (two_users["account_id"],))
            rows = cur.fetchall()
    finally:
        conn.close()
    assert len(rows) == 1, "user A could not read their own account — policy is too strict"


def test_user_cannot_insert_account_for_another_user(two_users: dict[str, Any]) -> None:
    conn = _connect_as(two_users["b"])
    try:
        with pytest.raises(psycopg.errors.InsufficientPrivilege), conn.cursor() as cur:
            cur.execute(
                """insert into public.accounts (user_id, vendor, kind, display_name)
                       values (%s, 'zerodha', 'broker', 'Hijacked')""",
                (two_users["a"],),
            )
    finally:
        conn.close()


def test_user_cannot_read_another_users_transactions(two_users: dict[str, Any]) -> None:
    """Same check one level down — via the accounts join, not a direct user_id column."""
    conn_admin = _connect()
    try:
        with conn_admin.cursor() as cur:
            cur.execute(
                """insert into public.transactions
                       (account_id, txn_at, amount, direction, merchant_raw, source, dedupe_hash)
                   values (%s, now(), 100, 'debit', 'Test Merchant', 'manual', %s)""",
                (two_users["account_id"], str(uuid.uuid4())),
            )
    finally:
        conn_admin.close()

    conn_b = _connect_as(two_users["b"])
    try:
        with conn_b.cursor() as cur:
            cur.execute(
                "select id from public.transactions where account_id = %s",
                (two_users["account_id"],),
            )
            rows = cur.fetchall()
    finally:
        conn_b.close()
    assert rows == [], "user B could read user A's transactions through the accounts join"


def test_shared_reference_data_is_readable_by_any_authenticated_user(
    two_users: dict[str, Any],
) -> None:
    """instruments/categories/concepts etc. are meant to be world-readable, not owner-scoped."""
    conn = _connect_as(two_users["b"])
    try:
        with conn.cursor() as cur:
            cur.execute("select count(*) from public.categories where is_system")
            row = cur.fetchone()
            assert row is not None
            (count,) = row
    finally:
        conn.close()
    assert count > 0, "shared system categories should be readable by any authenticated user"
