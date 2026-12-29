"""Zerodha Kite Connect adapter (Personal/free tier — holdings, positions, orders;
no market data, see docs/PROJECT_PLAN.md §3.1).
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from kiteconnect import KiteConnect

from .base import Credentials, Holding, Position, SipCommitment, Trade

IST = timezone(timedelta(hours=5, minutes=30))

# Every Coin fund name ends in this; it's noise once they're all direct plans.
_FUND_NAME_NOISE = (" - DIRECT PLAN", " - DIRECT", " DIRECT PLAN")


def _clean_fund_name(name: str) -> str:
    cleaned = name.strip()
    upper = cleaned.upper()
    for suffix in _FUND_NAME_NOISE:
        if upper.endswith(suffix):
            cleaned = cleaned[: len(cleaned) - len(suffix)]
            break
    return cleaned.strip(" -") or name


def next_token_expiry(now: datetime | None = None) -> datetime:
    """Kite access tokens die around 06:00 IST the next day — see PROJECT_PLAN.md §3.2.
    The daily report must never block on this; it only affects when a reconnect prompt
    is due.
    """
    now = now or datetime.now(IST)
    if now.tzinfo is None:
        now = now.replace(tzinfo=IST)  # assume naive input is already IST, not UTC
    expiry = datetime.combine(now.date(), time(6, 0), tzinfo=IST)
    if now >= expiry:
        expiry += timedelta(days=1)
    return expiry


class ZerodhaAdapter:
    vendor = "zerodha"

    def __init__(self, api_key: str, api_secret: str) -> None:
        self._api_key = api_key
        self._api_secret = api_secret

    def login_url(self) -> str:
        return str(KiteConnect(api_key=self._api_key).login_url())

    def exchange_token(self, request_token: str) -> Credentials:
        kite = KiteConnect(api_key=self._api_key)
        resp: dict[str, Any] = kite.generate_session(request_token, api_secret=self._api_secret)
        login_time = resp.get("login_time")
        return Credentials(
            access_token=resp["access_token"],
            external_id=str(resp["user_id"]),
            login_time=login_time if isinstance(login_time, datetime) else None,
        )

    def _client(self, creds: Credentials) -> KiteConnect:
        kite = KiteConnect(api_key=self._api_key)
        kite.set_access_token(creds.access_token)
        return kite

    def fetch_profile_name(self, creds: Credentials) -> str | None:
        """The account holder's real name — replaces the opaque 'Zerodha (AB1234)' label."""
        try:
            profile: dict[str, Any] = self._client(creds).profile()
        except Exception:
            return None
        name = profile.get("user_name")
        return str(name) if name else None

    def fetch_cash(self, creds: Credentials) -> float | None:
        """Available equity cash from margins. None on failure — never fake a balance."""
        try:
            margins: dict[str, Any] = self._client(creds).margins()
        except Exception:
            return None
        equity = margins.get("equity") if isinstance(margins, dict) else None
        if isinstance(equity, dict) and equity.get("net") is not None:
            return float(equity["net"])
        return None

    def fetch_holdings(self, creds: Credentials) -> list[Holding]:
        raw: list[dict[str, Any]] = self._client(creds).holdings()
        return [
            Holding(
                symbol=h["tradingsymbol"],
                exchange=h["exchange"],
                isin=h.get("isin") or None,
                qty=float(h["quantity"]),
                avg_price=float(h["average_price"]),
                last_price=float(h["last_price"]) if h.get("last_price") else None,
                close_price=float(h["close_price"]) if h.get("close_price") else None,
            )
            for h in raw
        ]

    def fetch_mf_holdings(self, creds: Credentials) -> list[Holding]:
        """Mutual funds live on a separate endpoint from demat holdings — omitting
        it silently hides whatever share of the portfolio sits in Coin. Kite leaves
        `pnl`/`xirr` at 0 for some accounts, but `average_price` is populated, so
        P&L is computed downstream from cost basis like any other holding."""
        raw: list[dict[str, Any]] = self._client(creds).mf_holdings()
        holdings: list[Holding] = []
        for h in raw:
            qty = float(h.get("quantity") or 0)
            if qty <= 0:
                continue  # fully redeemed folios still come back with quantity 0
            isin = h.get("tradingsymbol") or None  # MF "tradingsymbol" IS the ISIN
            holdings.append(
                Holding(
                    symbol=isin or str(h.get("fund", ""))[:32],
                    exchange=None,
                    isin=isin,
                    qty=qty,
                    avg_price=float(h.get("average_price") or 0),
                    last_price=float(h["last_price"]) if h.get("last_price") else None,
                    close_price=None,  # MF NAV is struck once daily — no intraday close
                    name=_clean_fund_name(str(h.get("fund", ""))),
                    kind="mf",
                    folio=h.get("folio") or None,
                )
            )
        return holdings

    def fetch_sips(self, creds: Credentials) -> list[SipCommitment]:
        raw: list[dict[str, Any]] = self._client(creds).mf_sips()
        sips: list[SipCommitment] = []
        for s in raw:
            next_raw = s.get("next_instalment")
            next_date: date | None = None
            if isinstance(next_raw, datetime):
                next_date = next_raw.date()
            elif isinstance(next_raw, date):
                next_date = next_raw
            elif isinstance(next_raw, str) and next_raw:
                try:
                    next_date = date.fromisoformat(next_raw[:10])
                except ValueError:
                    next_date = None
            sips.append(
                SipCommitment(
                    external_id=str(s.get("sip_id", "")),
                    symbol=str(s.get("tradingsymbol", "")),
                    name=_clean_fund_name(str(s.get("fund", ""))),
                    amount=float(s.get("instalment_amount") or 0),
                    frequency=str(s.get("frequency", "")),
                    next_instalment=next_date,
                    status=str(s.get("status", "")),
                )
            )
        return sips

    def fetch_positions(self, creds: Credentials) -> list[Position]:
        raw: dict[str, Any] = self._client(creds).positions()
        nets: list[dict[str, Any]] = raw.get("net", []) if isinstance(raw, dict) else []
        return [
            Position(
                symbol=p["tradingsymbol"],
                exchange=p["exchange"],
                qty=float(p["quantity"]),
                average_price=float(p["average_price"]),
                last_price=float(p["last_price"]) if p.get("last_price") else None,
                product=p.get("product", ""),
            )
            for p in nets
        ]

    def fetch_orders(self, creds: Credentials, since: date) -> list[Trade]:
        raw: list[dict[str, Any]] = self._client(creds).orders()
        trades: list[Trade] = []
        for o in raw:
            if o.get("status") != "COMPLETE":
                continue
            ts = o.get("order_timestamp")
            executed_at = ts if isinstance(ts, datetime) else datetime.now(IST)
            if executed_at.date() < since:
                continue
            trades.append(
                Trade(
                    symbol=o["tradingsymbol"],
                    exchange=o["exchange"],
                    side=str(o["transaction_type"]).lower(),
                    qty=float(o["filled_quantity"]),
                    price=float(o["average_price"]),
                    fees=0.0,
                    executed_at=executed_at,
                    external_order_id=str(o["order_id"]),
                )
            )
        return trades
