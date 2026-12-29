"""One-off maintenance: find and remove duplicated `transactions` rows.

Rows already stored before `merchant_key` and the reconciler's matching rules were
corrected. It applies the SAME predicates the live reconciler now uses
(`spend.reconcile.merchant_matches` and the running-balance test), so the cleanup
and future ingests agree by construction about what a duplicate is. Two rows in
one bucket (same account, date, direction and exact amount) are the same movement
when either holds:

1. **Their merchant keys match**, exactly or by prefix. An alert and a statement
   describe one charge differently — "ZOMATO" vs "ZOMATONEW DELHI" (the city is
   glued on and its own space lands mid-name), or "AMAZON PAY IN E COMMERCE" vs
   "AMAZON PAY IN E COMMERC BANGALORE" (the statement truncates to a fixed width).

2. **They leave the same running balance.** Some pairs share no text at all — an
   alert naming the rail ("IMPS to ..2222") against a statement naming the payee.
   Two genuinely separate debits of one amount on one day must leave *different*
   balances, so an identical balance is proof of a re-record.

Matching is transitive within a bucket (union-find), and the date must match
exactly rather than the reconciler's ±2 days — deliberately conservative, because
a wrong delete here cannot be undone.

Survivor choice: the statement-sourced row wins (authoritative, carries
`statement_id`); failing that, the higher confidence, then the oldest row.

Surviving rows also get `dedupe_hash` and `merchant_normalized` recomputed. That
is not optional: `persist.py` reads the stored `merchant_normalized` when looking
for candidates, so leaving it on a superseded algorithm makes the next ingest miss
these rows and duplicate them all over again.

Dry run by default — prints what it would do and changes nothing.
Pass --apply to execute, inside a single transaction.

    python scripts/dedupe_transactions.py            # report only
    python scripts/dedupe_transactions.py --apply    # delete + backfill
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import psycopg
from dotenv import load_dotenv

from finmanage.spend.reconcile import dedupe_hash, merchant_key, merchant_matches

_CONFIDENCE_RANK = {"confirmed": 2, "provisional": 1}


def _survivor_rank(row: dict) -> tuple[int, int, str]:
    """Higher is better; the max of the group survives."""
    return (
        1 if row["statement_id"] else 0,
        _CONFIDENCE_RANK.get(row["confidence"], 0),
        # created_at as a tiebreak: keep the row that has been referenced longest.
        "" if row["created_at"] is None else row["created_at"].isoformat(),
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="execute; otherwise dry run")
    args = ap.parse_args()

    load_dotenv(Path(__file__).resolve().parents[3] / ".env")
    url = os.environ["SUPABASE_DB_URL"]

    with psycopg.connect(url) as conn:
        cur = conn.execute(
            """
            select t.id, t.account_id, t.txn_at, t.amount, t.direction, t.merchant_raw,
                   t.dedupe_hash, t.statement_id, t.confidence::text, t.created_at,
                   t.running_balance, t.excluded, t.merchant_normalized,
                   a.display_name
              from transactions t join accounts a on a.id = t.account_id
             order by t.txn_at
            """
        )
        cols = [d[0] for d in cur.description]
        rows = [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]

    print(f"{len(rows)} transactions loaded\n")

    # Recompute the hash under the current merchant_key.
    for r in rows:
        r["new_key"] = merchant_key(r["merchant_raw"] or "")
        r["new_hash"] = dedupe_hash(
            str(r["account_id"]),
            Decimal(r["amount"]),
            None,  # last4 is not stored on the row; the account already scopes it
            r["txn_at"].date().isoformat(),
            r["new_key"],
        )

    doomed: dict[str, str] = {}  # id -> reason

    # Bucket by everything a duplicate must share, then decide within a bucket
    # using the SAME predicates the live reconciler uses (spend/reconcile.py), so
    # this cleanup and future ingests can never disagree about what a duplicate is.
    # Date is exact rather than the reconciler's ±2 days: conservative on purpose,
    # since a wrong delete here is unrecoverable.
    buckets: dict[tuple, list[dict]] = defaultdict(list)
    for r in rows:
        buckets[(r["account_id"], r["txn_at"].date(), r["direction"], Decimal(r["amount"]))].append(
            r
        )

    for bucket in buckets.values():
        if len(bucket) < 2:
            continue
        # Union-find over the bucket: two rows are the same movement if their
        # merchant keys match (exactly or by prefix) or they leave the same balance.
        parent = {str(r["id"]): str(r["id"]) for r in bucket}

        def find(x: str, parent: dict[str, str] = parent) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for i, a in enumerate(bucket):
            for b in bucket[i + 1 :]:
                same_balance = (
                    a["running_balance"] is not None
                    and b["running_balance"] is not None
                    and Decimal(a["running_balance"]) == Decimal(b["running_balance"])
                )
                if same_balance or merchant_matches(a["new_key"], b["new_key"]):
                    parent[find(str(b["id"]))] = find(str(a["id"]))

        clusters: dict[str, list[dict]] = defaultdict(list)
        for r in bucket:
            clusters[find(str(r["id"]))].append(r)
        for cluster in clusters.values():
            if len(cluster) < 2:
                continue
            keep = max(cluster, key=_survivor_rank)
            reason = (
                "same running balance"
                if keep["running_balance"] is not None
                and any(
                    r["running_balance"] is not None
                    and Decimal(r["running_balance"]) == Decimal(keep["running_balance"])
                    and r["id"] != keep["id"]
                    for r in cluster
                )
                else "merchant duplicate"
            )
            for r in cluster:
                if r["id"] != keep["id"]:
                    doomed[str(r["id"])] = reason

    by_id = {str(r["id"]): r for r in rows}
    total = sum(Decimal(by_id[i]["amount"]) for i in doomed if by_id[i]["direction"] == "debit")

    print(f"{len(doomed)} rows to delete — ₹{total:,.2f} of duplicated debits\n")
    for i, reason in sorted(doomed.items(), key=lambda kv: -Decimal(by_id[kv[0]]["amount"])):
        r = by_id[i]
        name = str(r["display_name"]).encode("ascii", "replace").decode()
        print(
            f"  {r['txn_at'].date()}  {name[:18]:18} {r['direction']:6} "
            f"{Decimal(r['amount']):>10,.2f}  {reason:22} | {(r['merchant_raw'] or '')[:34]}"
        )

    # `merchant_normalized` is the stored key that persist.py's candidate lookup
    # reads (_SELECT). Left on the old algorithm, every future ingest would miss
    # its match against these rows and duplicate them all over again — so it has
    # to be backfilled alongside the hash, not just the hash.
    rehash = [
        r
        for r in rows
        if str(r["id"]) not in doomed
        and (r["new_hash"] != r["dedupe_hash"] or r["new_key"] != r["merchant_normalized"])
    ]
    print(f"\n{len(rehash)} surviving rows need dedupe_hash + merchant_normalized backfilled")

    if not args.apply:
        print("\nDRY RUN — nothing changed. Re-run with --apply to execute.")
        return 0

    with psycopg.connect(url) as conn, conn.transaction():
        conn.execute(
            "delete from transactions where id = any(%s)",
            (list(doomed),),
        )
        # After the deletes, so the unique(account_id, dedupe_hash) constraint
        # cannot be violated mid-flight by two rows converging on one hash.
        for r in rehash:
            conn.execute(
                "update transactions "
                "   set dedupe_hash = %s, merchant_normalized = %s "
                " where id = %s",
                (r["new_hash"], r["new_key"], r["id"]),
            )
    print(f"\nAPPLIED — deleted {len(doomed)}, rehashed {len(rehash)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
