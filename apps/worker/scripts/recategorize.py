"""Re-run categorisation over stored transactions.

Categoriser changes only reach new rows otherwise, which is useless for a fix
aimed at history — CRED payments filed as subscriptions, for example, were rows
that already existed.

Precedence matches the live path in `spend/persist.py`:

1. a learned `merchant_rules` entry for this merchant — an explicit user
   correction, which this must never overwrite;
2. otherwise the keyword categoriser.

Rows whose current category already equals the computed one are left untouched,
so the report at the end is the real change set rather than a row count.

Dry run by default.

    python scripts/recategorize.py            # report only
    python scripts/recategorize.py --apply    # write
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import psycopg
from dotenv import load_dotenv

from finmanage.spend.categorize import ALL_CATEGORIES, UNCATEGORISED, categorize


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="execute; otherwise dry run")
    args = ap.parse_args()

    load_dotenv(Path(__file__).resolve().parents[3] / ".env")
    url = os.environ["SUPABASE_DB_URL"]

    with psycopg.connect(url) as conn:
        # Categories the rules can now produce may not exist yet (Entertainment,
        # Travel are new). Create them before anything references them.
        with conn.transaction():
            for name in ALL_CATEGORIES:
                conn.execute(
                    "insert into categories (user_id, name, is_system) "
                    "select null, %s, true where not exists ("
                    "  select 1 from categories where name = %s and is_system and user_id is null)",
                    (name, name),
                )

        by_name = {
            str(r[1]): str(r[0])
            for r in conn.execute(
                "select id, name from categories where is_system and user_id is null"
            ).fetchall()
        }

        rules = {
            (str(r[0]), str(r[1])): str(r[2])
            for r in conn.execute(
                "select user_id, merchant_key, category_id from merchant_rules "
                "where merchant_key is not null and category_id is not null"
            ).fetchall()
        }

        rows = conn.execute(
            """
            select t.id, t.merchant_raw, t.channel, t.category_id,
                   t.merchant_normalized, a.user_id
              from transactions t join accounts a on a.id = t.account_id
            """
        ).fetchall()

    moves: Counter[str] = Counter()
    updates: list[tuple[str, str]] = []
    for txn_id, merchant_raw, channel, current, key, user_id in rows:
        learned = rules.get((str(user_id), str(key or "")))
        computed = categorize(merchant_raw or "", channel)
        # Never demote a categorised row to Uncategorised. The existing answer may
        # be a human's — a correction made before rules were recorded, or one whose
        # rule was lost — and "the keyword list has no opinion" is not grounds to
        # throw that away. Silently reverting a user's own edit is the worst thing
        # a bulk job can do.
        if computed == UNCATEGORISED and learned is None and current is not None:
            continue
        target = learned or by_name.get(computed)
        if target is None or str(current or "") == target:
            continue
        was = next((n for n, i in by_name.items() if i == str(current or "")), "Uncategorised")
        now = next((n for n, i in by_name.items() if i == target), "?")
        moves[f"{was} -> {now}"] += 1
        updates.append((target, str(txn_id)))

    print(f"{len(rows)} transactions scanned, {len(updates)} would change\n")
    for move, count in moves.most_common():
        print(f"  {count:>5}  {move}")

    if not args.apply:
        print("\nDRY RUN - nothing changed. Re-run with --apply to execute.")
        return 0

    with psycopg.connect(url) as conn, conn.transaction():
        for category_id, txn_id in updates:
            conn.execute(
                "update transactions set category_id = %s where id = %s", (category_id, txn_id)
            )
    print(f"\nAPPLIED - recategorised {len(updates)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
