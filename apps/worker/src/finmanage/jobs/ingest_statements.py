"""Statement ingestion — fetch e-statement PDFs, decrypt, parse, persist.

For each connected email account: pull recent statement PDFs, and for each bank we
have a parser + a stored password for, decrypt → parse → persist through the same
reconcile core as email alerts, but with source=statement (authoritative — it
upgrades any provisional alert rows and de-dupes).

A bank whose password isn't set yet is reported in ``needs_password`` rather than
failing the whole run, so the UI can prompt for it.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

import psycopg
import structlog

from finmanage.adapters.email.gmail_client import GmailClientError
from finmanage.adapters.statement.base import ParsedStatement, StatementDoc
from finmanage.adapters.statement.gmail import fetch_statement_pdfs
from finmanage.adapters.statement.pdf import PdfDecryptError, extract_pages_text, open_pdf
from finmanage.adapters.statement.registry import find_parser
from finmanage.config import get_settings
from finmanage.crypto import CredentialCipher
from finmanage.db.queries import (
    load_latest_credential,
    load_statement_secret,
    upsert_account,
    upsert_card_statement,
)
from finmanage.db.session import raw_connection
from finmanage.spend.models import TxnSource
from finmanage.spend.persist import persist_parsed, resolve_account

log = structlog.get_logger()


@dataclass(slots=True)
class StatementIngestSummary:
    pdfs_fetched: int = 0
    statements_parsed: int = 0
    parsed_txns: int = 0
    needs_password: list[str] = field(default_factory=list)  # vendors missing a password
    decrypt_failures: int = 0
    decisions: dict[str, int] = field(default_factory=dict)

    def bump(self, action: str) -> None:
        self.decisions[action] = self.decisions.get(action, 0) + 1


def ingest_statements_for_user(
    user_id: str, *, newer_than_days: int = 400
) -> StatementIngestSummary:
    settings = get_settings()
    cipher = CredentialCipher.from_env()
    summary = StatementIngestSummary()

    with raw_connection() as conn, conn.cursor() as cur:
        cur.execute(
            "select id from accounts "
            "where user_id = %s and vendor = 'google' and kind = 'email' limit 1",
            (user_id,),
        )
        row = cur.fetchone()
        if row is None:
            raise ValueError("no email account connected")
        refresh_token = load_latest_credential(cur, account_id=str(row[0]), cipher=cipher)

    if refresh_token is None:
        raise GmailClientError("email token expired — reconnect required")

    docs = fetch_statement_pdfs(
        client_id=settings.google_client_id,
        client_secret=settings.google_client_secret,
        refresh_token=refresh_token.decode(),
        newer_than_days=newer_than_days,
    )
    summary.pdfs_fetched = len(docs)

    # Cache decrypted-password lookups per vendor for this run.
    seen_missing: set[str] = set()

    with raw_connection() as conn, conn.cursor() as cur:
        for doc in docs:
            parser = find_parser(doc)
            if parser is None:
                continue
            # The password may live under a distinct key (a bank's savings vs card
            # statement use different passwords but the same account vendor).
            secret_key = getattr(parser, "secret_key", parser.vendor)

            password = load_statement_secret(cur, user_id=user_id, vendor=secret_key, cipher=cipher)
            # A parser whose secret_key was renamed still reads the password saved
            # under the old name — the secret is AEAD-bound to its vendor string, so
            # it cannot be migrated in place without the plaintext.
            for legacy in () if password else getattr(parser, "legacy_secret_keys", ()):
                password = load_statement_secret(cur, user_id=user_id, vendor=legacy, cipher=cipher)
                if password is not None:
                    break
            if password is None:
                if secret_key not in seen_missing:
                    seen_missing.add(secret_key)
                    summary.needs_password.append(secret_key)
                continue

            try:
                pages = extract_pages_text(open_pdf(doc.pdf_bytes, password))
            except PdfDecryptError:
                summary.decrypt_failures += 1
                continue

            result = parser.parse(pages)
            summary.statements_parsed += 1
            _persist_statement(cur, user_id=user_id, doc=doc, result=result, summary=summary)

    log.info(
        "ingest_statements.done",
        user_id=user_id,
        fetched=summary.pdfs_fetched,
        parsed=summary.statements_parsed,
        txns=summary.parsed_txns,
        needs_password=summary.needs_password,
        decisions=summary.decisions,
    )
    return summary


def _persist_statement(
    cur: psycopg.Cursor,
    *,
    user_id: str,
    doc: StatementDoc,
    result: ParsedStatement,
    summary: StatementIngestSummary,
) -> None:
    if result.last4 is None:
        return
    account_id = resolve_account(cur, user_id=user_id, vendor=result.vendor, last4=result.last4)
    if account_id is None:
        prefix = "A/c" if result.account_kind == "bank" else "card"
        account_id = upsert_account(
            cur,
            user_id=user_id,
            vendor=result.vendor,
            kind=result.account_kind,
            display_name=f"{result.vendor.upper()} {prefix} ··{result.last4}",
            external_id=result.last4,
        )

    # A credit-card statement carries the billing summary (dues, due date, period).
    statement_id: str | None = None
    if result.has_billing_summary:
        statement_id = upsert_card_statement(
            cur,
            account_id=account_id,
            period_start=result.period_start,
            period_end=result.period_end,
            total_due=result.total_due,
            min_due=result.min_due,
            due_date=result.due_date,
            pdf_ref=doc.message_id,
        )

    # enumerate order IS the ledger order — parsers emit lines as printed, which
    # is the only record of what happened first on a given day.
    for seq, parsed in enumerate(result.txns):
        summary.parsed_txns += 1
        # The parser leaves last4 empty (it only knows the full account number);
        # stamp it here so reconcile/dedup key on the right account.
        decision = persist_parsed(
            cur,
            account_id=account_id,
            parsed=replace(parsed, last4=result.last4),
            source=TxnSource.STATEMENT,
            source_ref=doc.message_id,
            statement_id=statement_id,
            ledger_seq=seq,
            user_id=user_id,
        )
        summary.bump(decision.action)
