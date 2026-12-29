"""End-to-end persist tests: parsed transaction → reconcile → transactions table.

Exercises the real DB path (candidate lookup, upgrade, refund link, literal-dup
guard) against local Postgres. Skips cleanly when no DB is reachable, so it never
blocks a run without Docker. Requires migrations applied (incl. reverses_id).
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal
from typing import Any

import psycopg
import pytest

from finmanage.adapters.email.base import ParsedTxn
from finmanage.spend.models import Direction, TxnSource
from finmanage.spend.persist import persist_parsed, resolve_account
from finmanage.spend.reconcile import merchant_key

DB_URL = os.environ.get(
    "SUPABASE_DB_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
)


@pytest.fixture()
def account() -> Iterator[dict[str, Any]]:
    try:
        conn = psycopg.connect(DB_URL, autocommit=True, connect_timeout=2)
    except psycopg.OperationalError as exc:
        pytest.skip(f"no local Postgres at {DB_URL}: {exc}")

    user_id, account_id = uuid.uuid4(), uuid.uuid4()
    with conn.cursor() as cur:
        cur.execute(
            "insert into auth.users (id, email) values (%s, %s)", (user_id, f"{user_id}@t.local")
        )
        cur.execute(
            """insert into accounts (id, user_id, vendor, kind, display_name, external_id)
               values (%s, %s, 'hdfc', 'credit_card', 'HDFC Card', '1234')""",
            (account_id, user_id),
        )
    yield {"conn": conn, "user_id": str(user_id), "account_id": str(account_id)}
    with conn.cursor() as cur:
        cur.execute("delete from transactions where account_id = %s", (account_id,))
        cur.execute("delete from merchant_rules where user_id = %s", (user_id,))
        cur.execute("delete from accounts where id = %s", (account_id,))
        cur.execute("delete from auth.users where id = %s", (user_id,))
    conn.close()


def _parsed(
    amount: str,
    day: int,
    merchant: str = "Swiggy",
    last4: str = "1234",
    direction: Direction = Direction.DEBIT,
) -> ParsedTxn:
    return ParsedTxn(
        amount=Decimal(amount),
        direction=direction,
        merchant_raw=merchant,
        txn_at=datetime(2026, 9, day, 12, 0),
        last4=last4,
    )


def _count(conn: psycopg.Connection, account_id: str) -> int:
    with conn.cursor() as cur:
        cur.execute("select count(*) from transactions where account_id = %s", (account_id,))
        row = cur.fetchone()
        assert row is not None
        return int(row[0])


def test_resolve_account_maps_card_last4(account: dict[str, Any]) -> None:
    with account["conn"].cursor() as cur:
        got = resolve_account(cur, user_id=account["user_id"], vendor="hdfc", last4="1234")
    assert got == account["account_id"]
    with account["conn"].cursor() as cur:
        assert resolve_account(cur, user_id=account["user_id"], vendor="hdfc", last4="9999") is None


def test_alert_then_statement_upgrades_not_duplicates(account: dict[str, Any]) -> None:
    conn, acc = account["conn"], account["account_id"]
    with conn.cursor() as cur:
        d1 = persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("449", 10),
            source=TxnSource.EMAIL_ALERT,
            source_ref="a1",
        )
    assert d1.action == "insert_provisional"
    assert _count(conn, acc) == 1

    with conn.cursor() as cur:
        # statement lands two days later (settlement), same charge
        d2 = persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("449", 12),
            source=TxnSource.STATEMENT,
            source_ref="s1",
        )
    assert d2.action == "upgrade"
    assert _count(conn, acc) == 1, "must upgrade in place, not create a second row"

    with conn.cursor() as cur:
        cur.execute("select confidence from transactions where account_id = %s", (acc,))
        row = cur.fetchone()
        assert row is not None and row[0] == "confirmed"


def test_literal_reingestion_is_a_no_op(account: dict[str, Any]) -> None:
    conn, acc = account["conn"], account["account_id"]
    with conn.cursor() as cur:
        persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("320", 10),
            source=TxnSource.EMAIL_ALERT,
            source_ref="dup",
        )
    with conn.cursor() as cur:
        persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("320", 10),
            source=TxnSource.EMAIL_ALERT,
            source_ref="dup",
        )
    assert _count(conn, acc) == 1


def test_refund_links_to_prior_debit(account: dict[str, Any]) -> None:
    conn, acc = account["conn"], account["account_id"]
    with conn.cursor() as cur:
        persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("500", 5),
            source=TxnSource.STATEMENT,
            source_ref="deb",
        )
        cur.execute("select id from transactions where account_id = %s", (acc,))
        debit_row = cur.fetchone()
        assert debit_row is not None
        debit_id = str(debit_row[0])

    with conn.cursor() as cur:
        d = persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("500", 20, direction=Direction.CREDIT),
            source=TxnSource.EMAIL_ALERT,
            source_ref="ref",
        )
    assert d.action == "link_refund"
    assert _count(conn, acc) == 2, "refund is its own row, linked — never nets the debit away"

    with conn.cursor() as cur:
        cur.execute(
            "select reverses_id from transactions where account_id = %s and direction = 'credit'",
            (acc,),
        )
        row = cur.fetchone()
        assert row is not None and str(row[0]) == debit_id


def test_two_distinct_charges_same_merchant_same_day_both_recorded(account: dict[str, Any]) -> None:
    conn, acc = account["conn"], account["account_id"]
    with conn.cursor() as cur:
        persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("449", 10),
            source=TxnSource.EMAIL_ALERT,
            source_ref="c1",
        )
        persist_parsed(
            cur,
            account_id=acc,
            parsed=_parsed("512", 10),
            source=TxnSource.EMAIL_ALERT,
            source_ref="c2",
        )
    assert _count(conn, acc) == 2, "different amounts are different charges — must not merge"


def test_learned_rule_beats_the_keyword_categoriser(account: dict[str, Any]) -> None:
    """A user correction must stick across syncs, not be re-guessed every time.

    "Swiggy" keyword-categorises to Food & Dining. Once the user files it under
    Groceries, a merchant_rules row keyed on the normalised merchant should win —
    including for the statement's differently-spelled "SwiggyBENGALURU", which
    reduces to the same key.
    """
    conn, account_id, user_id = account["conn"], account["account_id"], account["user_id"]
    with conn.cursor() as cur:
        cur.execute("select id from categories where name = 'Groceries' limit 1")
        row = cur.fetchone()
        assert row is not None, "seed categories missing"
        groceries = row[0]
        cur.execute(
            """insert into merchant_rules (user_id, merchant_key, merchant, category_id)
               values (%s, %s, %s, %s)""",
            (user_id, merchant_key("Swiggy"), "Swiggy", groceries),
        )

        persist_parsed(
            cur,
            account_id=account_id,
            parsed=_parsed("410.00", 4, merchant="SwiggyBENGALURU"),
            source=TxnSource.EMAIL_ALERT,
            source_ref="rule-1",
            user_id=user_id,
        )
        cur.execute(
            "select category_id from transactions where account_id = %s and source_ref = 'rule-1'",
            (account_id,),
        )
        got = cur.fetchone()
        assert got is not None
        assert got[0] == groceries


def test_without_a_rule_the_categoriser_still_decides(account: dict[str, Any]) -> None:
    """The rule layer must not swallow the default path when no rule exists."""
    conn, account_id, user_id = account["conn"], account["account_id"], account["user_id"]
    with conn.cursor() as cur:
        persist_parsed(
            cur,
            account_id=account_id,
            parsed=_parsed("120.00", 5, merchant="Swiggy"),
            source=TxnSource.EMAIL_ALERT,
            source_ref="rule-2",
            user_id=user_id,
        )
        cur.execute(
            """select c.name from transactions t join categories c on c.id = t.category_id
               where t.account_id = %s and t.source_ref = 'rule-2'""",
            (account_id,),
        )
        got = cur.fetchone()
        assert got is not None
        assert got[0] == "Food & Dining"
