"""FastAPI entrypoint — action endpoints + health. See IMPLEMENTATION_PLAN.md §3.

Phase 0 shipped ``/health`` and the auth dependency. Phase 1 adds the Zerodha
connect-now flow: exchange a request_token, encrypt and store it, do an
immediate holdings sync so the UI has something to show right after linking.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated

import structlog
from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel

from finmanage.adapters.broker.base import Credentials
from finmanage.adapters.broker.registry import get_broker_adapter
from finmanage.adapters.broker.zerodha import next_token_expiry
from finmanage.config import Settings, get_settings
from finmanage.crypto import CredentialCipher
from finmanage.db.queries import (
    load_latest_credential,
    mark_account_stale,
    store_credential,
    store_statement_secret,
    upsert_account,
)
from finmanage.db.session import raw_connection
from finmanage.jobs.sync import sync_account
from finmanage.scheduler import build_scheduler

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Start the cron scheduler with the app, stop it on shutdown. Under
    `uvicorn --reload` this runs per worker process; max_instances=1 on each job
    keeps a reload from stacking duplicate runs."""
    scheduler = build_scheduler()
    scheduler.start()
    log.info("worker.started", jobs=[j.id for j in scheduler.get_jobs()])
    try:
        yield
    finally:
        scheduler.shutdown(wait=False)


app = FastAPI(title="FinManage worker", version="0.0.0", lifespan=lifespan)


def require_worker_secret(
    x_worker_secret: Annotated[str | None, Header()] = None,
    settings: Annotated[Settings, Depends(get_settings)] = ...,  # type: ignore[assignment]
) -> None:
    """Shared-secret gate for web -> worker calls."""

    if not settings.worker_shared_secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "worker secret not configured")
    if x_worker_secret != settings.worker_shared_secret:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "bad worker secret")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/detail", dependencies=[Depends(require_worker_secret)])
def health_detail() -> dict[str, object]:
    # TODO(P0-9 / Phase 5): last successful run per source, credential expiry countdowns.
    return {"status": "ok", "jobs": {}}


class KiteExchangeRequest(BaseModel):
    user_id: str
    request_token: str


class KiteExchangeResponse(BaseModel):
    status: str
    account_id: str
    holdings_count: int


@app.post(
    "/actions/kite/exchange-token",
    dependencies=[Depends(require_worker_secret)],
    response_model=KiteExchangeResponse,
)
def kite_exchange_token(body: KiteExchangeRequest) -> KiteExchangeResponse:
    """Called by the web app's /api/kite/callback route right after Zerodha's redirect.
    Never called from the browser directly — request_token is single-use and short-lived,
    but the api_secret needed to redeem it never leaves the worker either way."""
    adapter = get_broker_adapter("zerodha")
    try:
        creds = adapter.exchange_token(body.request_token)
    except Exception as exc:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"Kite token exchange failed: {exc}"
        ) from exc

    cipher = CredentialCipher.from_env()
    with raw_connection() as conn, conn.cursor() as cur:
        account_id = upsert_account(
            cur,
            user_id=body.user_id,
            vendor="zerodha",
            kind="broker",
            display_name=f"Zerodha ({creds.external_id})",
            external_id=creds.external_id,
        )
        store_credential(
            cur,
            account_id=account_id,
            cipher=cipher,
            plaintext=creds.access_token.encode(),
            expires_at=next_token_expiry(),
        )

    try:
        result = sync_account(adapter, creds, account_id)
    except Exception as exc:
        # The connection itself succeeded and is stored — a holdings-fetch hiccup
        # shouldn't undo that. The scheduled sync job will pick it up next run.
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, f"connected, but holdings fetch failed: {exc}"
        ) from exc

    return KiteExchangeResponse(
        status="ok", account_id=account_id, holdings_count=result.holdings_count
    )


class SyncRequest(BaseModel):
    user_id: str


class SyncResponse(BaseModel):
    status: str
    holdings_count: int
    sips_count: int


@app.post(
    "/actions/sync-holdings",
    dependencies=[Depends(require_worker_secret)],
    response_model=SyncResponse,
)
def sync_holdings_action(body: SyncRequest) -> SyncResponse:
    """Re-sync using the stored credential. Kite tokens die ~06:00 IST daily and
    can't be refreshed without an interactive login, so an expired token isn't an
    error condition — it marks the account stale and asks for a reconnect, while
    the last good snapshot stays readable (docs/PROJECT_PLAN.md §3.2)."""
    cipher = CredentialCipher.from_env()

    with raw_connection() as conn, conn.cursor() as cur:
        cur.execute(
            """select id, external_id from accounts
               where user_id = %s and vendor = 'zerodha' order by created_at limit 1""",
            (body.user_id,),
        )
        row = cur.fetchone()
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no zerodha account linked")
        account_id, external_id = str(row[0]), str(row[1])

        token = load_latest_credential(cur, account_id=account_id, cipher=cipher)
        if token is None:
            mark_account_stale(cur, account_id=account_id)
            raise HTTPException(
                status.HTTP_409_CONFLICT, "zerodha token expired — reconnect required"
            )

    adapter = get_broker_adapter("zerodha")
    creds = Credentials(access_token=token.decode(), external_id=external_id)
    try:
        result = sync_account(adapter, creds, account_id)
    except Exception as exc:
        with raw_connection() as conn, conn.cursor() as cur:
            mark_account_stale(cur, account_id=account_id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"holdings fetch failed: {exc}") from exc

    return SyncResponse(
        status="ok", holdings_count=result.holdings_count, sips_count=result.sips_count
    )


class IngestEmailResponse(BaseModel):
    status: str
    emails_fetched: int
    emails_matched: int
    parsed_txns: int
    unmapped: int
    decisions: dict[str, int]


@app.post(
    "/actions/ingest-email",
    dependencies=[Depends(require_worker_secret)],
    response_model=IngestEmailResponse,
)
def ingest_email_action(body: SyncRequest) -> IngestEmailResponse:
    """Fetch this user's recent bank alerts and run them through parse→reconcile→persist."""
    from finmanage.adapters.email.gmail_client import GmailClientError
    from finmanage.jobs.ingest_email import ingest_for_user

    try:
        summary = ingest_for_user(body.user_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except GmailClientError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc

    return IngestEmailResponse(
        status="ok",
        emails_fetched=summary.emails_fetched,
        emails_matched=summary.emails_matched,
        parsed_txns=summary.parsed_txns,
        unmapped=summary.unmapped,
        decisions=summary.decisions,
    )


class StatementPasswordRequest(BaseModel):
    user_id: str
    vendor: str  # 'bob' | 'sbi' | …
    password: str


@app.post("/actions/statement/set-password", dependencies=[Depends(require_worker_secret)])
def set_statement_password(body: StatementPasswordRequest) -> dict[str, str]:
    """Store the e-statement PDF password for a bank, encrypted at rest. Needed
    before statements can be decrypted (the PDF hides the account number until then)."""
    cipher = CredentialCipher.from_env()
    with raw_connection() as conn, conn.cursor() as cur:
        store_statement_secret(
            cur,
            user_id=body.user_id,
            vendor=body.vendor.lower(),
            cipher=cipher,
            password=body.password,
        )
    return {"status": "ok", "vendor": body.vendor.lower()}


class IngestStatementsResponse(BaseModel):
    status: str
    pdfs_fetched: int
    statements_parsed: int
    parsed_txns: int
    needs_password: list[str]
    decrypt_failures: int
    decisions: dict[str, int]


class IngestNewsResponse(BaseModel):
    status: str
    fetched: int
    inserted: int
    matched_items: int
    matches: int
    by_source: dict[str, int]


@app.post(
    "/actions/ingest-news",
    dependencies=[Depends(require_worker_secret)],
    response_model=IngestNewsResponse,
)
def ingest_news_action() -> IngestNewsResponse:
    """Pull the market-news feeds and match items to held instruments.

    Takes no user: news is shared reference data, one row per article however
    many people hold the company. Only `news_matches` is portfolio-specific.
    """
    from finmanage.jobs.ingest_news import ingest_news

    summary = ingest_news()
    return IngestNewsResponse(
        status="ok",
        fetched=summary.fetched,
        inserted=summary.inserted,
        matched_items=summary.matched_items,
        matches=summary.matches,
        by_source=summary.by_source,
    )


@app.post(
    "/actions/ingest-statements",
    dependencies=[Depends(require_worker_secret)],
    response_model=IngestStatementsResponse,
)
def ingest_statements_action(body: SyncRequest) -> IngestStatementsResponse:
    """Fetch this user's bank e-statement PDFs and run them through
    decrypt→parse→reconcile→persist (source=statement)."""
    from finmanage.adapters.email.gmail_client import GmailClientError
    from finmanage.jobs.ingest_statements import ingest_statements_for_user

    try:
        summary = ingest_statements_for_user(body.user_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except GmailClientError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc

    return IngestStatementsResponse(
        status="ok",
        pdfs_fetched=summary.pdfs_fetched,
        statements_parsed=summary.statements_parsed,
        parsed_txns=summary.parsed_txns,
        needs_password=summary.needs_password,
        decrypt_failures=summary.decrypt_failures,
        decisions=summary.decisions,
    )


class GoogleExchangeRequest(BaseModel):
    user_id: str
    code: str


class GoogleExchangeResponse(BaseModel):
    status: str
    account_id: str
    email: str


@app.post(
    "/actions/google/exchange-token",
    dependencies=[Depends(require_worker_secret)],
    response_model=GoogleExchangeResponse,
)
def google_exchange_token(body: GoogleExchangeRequest) -> GoogleExchangeResponse:
    """Called by the web /api/google/callback after Google's redirect. Exchanges the
    one-time code for a refresh token and stores it encrypted, modelled as an
    'email' account so it reuses the same credential machinery as the broker."""
    from datetime import timedelta

    from finmanage.adapters.email.gmail_auth import GmailAuth, GmailAuthError

    settings = get_settings()
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Google OAuth not configured")

    redirect_uri = f"{settings.app_base_url}/api/google/callback"
    auth = GmailAuth(settings.google_client_id, settings.google_client_secret, redirect_uri)
    try:
        creds = auth.exchange_code(body.code)
    except GmailAuthError as exc:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"Google token exchange failed: {exc}"
        ) from exc

    cipher = CredentialCipher.from_env()
    with raw_connection() as conn, conn.cursor() as cur:
        account_id = upsert_account(
            cur,
            user_id=body.user_id,
            vendor="google",
            kind="email",
            display_name=creds.email or "Gmail",
            external_id=creds.email or "gmail",
        )
        store_credential(
            cur,
            account_id=account_id,
            cipher=cipher,
            plaintext=creds.refresh_token.encode(),
            # Testing-mode refresh tokens expire in 7 days (PROJECT_PLAN.md §3.3);
            # this drives a "reconnect email" prompt, same pattern as the broker.
            expires_at=datetime.now(UTC) + timedelta(days=7),
        )

    return GoogleExchangeResponse(status="ok", account_id=account_id, email=creds.email)
