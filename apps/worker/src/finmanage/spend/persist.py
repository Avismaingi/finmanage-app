"""Bridge: a parsed transaction → the reconcile core → the transactions table.

This is where the pure decision from reconcile.py meets the DB. It resolves the
card to an account, looks up the exact candidate sets the reconciler needs
(same-key within ±2 days; opposite-direction debits within 30 days for refunds),
then applies the decision. The DB's ``unique(account_id, dedupe_hash)`` is the
final backstop against literal double-insertion.
"""

from __future__ import annotations

from datetime import timedelta

import psycopg

from finmanage.adapters.email.base import ParsedTxn
from finmanage.db.queries import load_merchant_rule_category, resolve_system_category
from finmanage.spend.categorize import categorize
from finmanage.spend.models import (
    Confidence,
    Direction,
    ExistingTransaction,
    RawTransaction,
    TxnSource,
)
from finmanage.spend.reconcile import (
    MATCH_WINDOW_DAYS,
    REFUND_WINDOW_DAYS,
    Decision,
    dedupe_hash,
    is_balance_duplicate,
    merchant_key,
    merchant_matches,
    reconcile,
)


def resolve_account(
    cur: psycopg.Cursor, *, user_id: str, vendor: str, last4: str | None
) -> str | None:
    """Map (bank vendor, card last4) → a linked credit_card/bank account. None when
    the card isn't linked yet — the caller surfaces that as 'needs linking' rather
    than mis-attributing spend to the wrong account."""
    if last4 is None:
        return None
    cur.execute(
        """select id from accounts
           where user_id = %s and vendor = %s and external_id = %s
             and kind in ('credit_card', 'bank') limit 1""",
        (user_id, vendor, last4),
    )
    row = cur.fetchone()
    return str(row[0]) if row else None


def _row_to_existing(row: tuple[object, ...]) -> ExistingTransaction:
    return ExistingTransaction(
        id=str(row[0]),
        amount=row[1],  # type: ignore[arg-type]
        direction=Direction(str(row[2])),
        merchant_key=str(row[3] or ""),
        txn_at=row[4],  # type: ignore[arg-type]
        source=TxnSource(str(row[5])),
        confidence=Confidence(str(row[6])),
        last4=str(row[7]) if row[7] is not None else None,
        source_ref=str(row[8]) if row[8] is not None else None,
        running_balance=row[9],  # type: ignore[arg-type]
    )


_SELECT = (
    "id, amount, direction, merchant_normalized, txn_at, source, confidence, last4, "
    "source_ref, running_balance"
)


def persist_parsed(
    cur: psycopg.Cursor,
    *,
    account_id: str,
    parsed: ParsedTxn,
    source: TxnSource,
    source_ref: str | None,
    statement_id: str | None = None,
    ledger_seq: int | None = None,
    user_id: str | None = None,
) -> Decision:
    """Reconcile one parsed transaction against what's already stored, then apply.

    ``ledger_seq`` is the row's position in its source statement ledger. A
    statement carries no intra-day time, so without it every row from one day is
    indistinguishable in order and the day's closing balance is unrecoverable.
    None for email alerts, which carry a real timestamp.
    """
    m_key = merchant_key(parsed.merchant_raw)
    new = RawTransaction(
        account_id=account_id,
        amount=parsed.amount,
        direction=parsed.direction,
        merchant_raw=parsed.merchant_raw,
        txn_at=parsed.txn_at,
        source=source,
        last4=parsed.last4,
        source_ref=source_ref,
        channel=parsed.channel,
        running_balance=parsed.running_balance,
    )

    day = parsed.txn_at.date()
    lo, hi = day - timedelta(days=MATCH_WINDOW_DAYS), day + timedelta(days=MATCH_WINDOW_DAYS)
    # Deliberately NOT filtered on merchant_normalized in SQL. Equality there
    # missed two real shapes — a statement truncating the merchant, and an alert
    # naming the payment rail where the statement names the payee — so the
    # merchant test moved into Python (`merchant_matches`) and the balance test
    # (`is_balance_duplicate`) gets to see the same rows. The set stays tiny: same
    # account, same exact amount, ±2 days.
    cur.execute(
        f"select {_SELECT} from transactions "
        "where account_id = %s and amount = %s and last4 is not distinct from %s "
        "and txn_at::date between %s and %s",
        (account_id, parsed.amount, parsed.last4, lo, hi),
    )
    nearby = tuple(_row_to_existing(r) for r in cur.fetchall())

    # A shared running balance is proof of a re-record regardless of wording.
    twin = is_balance_duplicate(new, nearby)
    if twin is not None:
        return Decision("duplicate", "same running balance on the same day", twin.id)

    candidates = tuple(c for c in nearby if merchant_matches(m_key, c.merchant_key))

    refund_candidates: tuple[ExistingTransaction, ...] = ()
    if parsed.direction == Direction.CREDIT:
        rlo = day - timedelta(days=REFUND_WINDOW_DAYS)
        cur.execute(
            f"select {_SELECT} from transactions "
            "where account_id = %s and direction = 'debit' and amount = %s "
            "and last4 is not distinct from %s and txn_at::date between %s and %s",
            (account_id, parsed.amount, parsed.last4, rlo, day),
        )
        refund_candidates = tuple(
            c
            for c in (_row_to_existing(r) for r in cur.fetchall())
            if merchant_matches(m_key, c.merchant_key)
        )

    decision = reconcile(new, candidates, refund_candidates=refund_candidates)
    _apply(cur, decision, new, m_key, source, statement_id, ledger_seq, user_id)
    return decision


def _apply(
    cur: psycopg.Cursor,
    decision: Decision,
    new: RawTransaction,
    m_key: str,
    source: TxnSource,
    statement_id: str | None = None,
    ledger_seq: int | None = None,
    user_id: str | None = None,
) -> None:
    if decision.action == "duplicate":
        # Re-seeing a statement line we already hold is the moment we learn its
        # ledger position, so stamp it if the row predates the column. coalesce
        # keeps the first sequence we ever recorded rather than letting a later,
        # differently-parsed run overwrite it.
        if ledger_seq is not None and decision.target_id is not None:
            cur.execute(
                "update transactions set ledger_seq = coalesce(ledger_seq, %s) where id = %s",
                (ledger_seq, decision.target_id),
            )
        return

    if decision.action == "upgrade":
        # An email alert is now confirmed by its statement line — also stamp the
        # statement link so the txn shows under that billing cycle, and the ledger
        # position, which only the statement knows.
        cur.execute(
            "update transactions set confidence = 'confirmed', source = %s, "
            "statement_id = coalesce(%s, statement_id), "
            "ledger_seq = coalesce(ledger_seq, %s) where id = %s",
            (source.value, statement_id, ledger_seq, decision.target_id),
        )
        return

    confidence = (
        Confidence.CONFIRMED
        if decision.action in ("insert_confirmed", "link_refund")
        and source != TxnSource.EMAIL_ALERT
        else Confidence.PROVISIONAL
        if source == TxnSource.EMAIL_ALERT
        else Confidence.CONFIRMED
    )
    needs_review = decision.action == "review"
    d_hash = dedupe_hash(
        new.account_id, new.amount, new.last4, new.txn_at.date().isoformat(), m_key
    )
    # A user rule wins over the keyword categoriser: it is an explicit correction
    # for this exact merchant, and without consulting it every sync would quietly
    # re-guess the answer the user already rejected.
    category_id = (
        load_merchant_rule_category(cur, user_id=user_id, merchant_key=m_key)
        if user_id is not None
        else None
    ) or resolve_system_category(cur, categorize(new.merchant_raw, new.channel))

    cur.execute(
        """
        insert into transactions
            (account_id, txn_at, amount, direction, merchant_raw, merchant_normalized,
             last4, source, source_ref, dedupe_hash, confidence, needs_review, reverses_id,
             channel, running_balance, category_id, statement_id, ledger_seq)
        values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        on conflict (account_id, dedupe_hash) do nothing
        """,
        (
            new.account_id,
            new.txn_at,
            new.amount,
            new.direction.value,
            new.merchant_raw,
            m_key,
            new.last4,
            source.value,
            new.source_ref,
            d_hash,
            confidence.value,
            needs_review,
            decision.target_id if decision.action == "link_refund" else None,
            new.channel,
            new.running_balance,
            category_id,
            statement_id,
            ledger_seq,
        ),
    )
