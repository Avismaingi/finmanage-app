"""BrokerAdapter protocol — the vendor-agnostic broker integration surface.

See docs/IMPLEMENTATION_PLAN.md §4.1. Zerodha (zerodha.py) is the first
implementation; a second broker is purely additive against this same
interface — no core changes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Protocol


@dataclass(frozen=True, slots=True)
class Credentials:
    """What survives a login — just enough to authenticate later calls."""

    access_token: str
    external_id: str  # the broker's own user/client id, used as accounts.external_id
    login_time: datetime | None = None


@dataclass(frozen=True, slots=True)
class Holding:
    """One position. Covers both demat equity/ETF/SGB and mutual-fund units —
    they come from different Kite endpoints but land in the same table, keyed by
    `kind`, so the portfolio is one list rather than two disjoint ones."""

    symbol: str
    exchange: str | None
    isin: str | None
    qty: float
    avg_price: float
    last_price: float | None
    close_price: float | None
    name: str | None = None  # display name — MF fund name; falls back to symbol
    kind: str = "equity"  # maps to instruments.kind ('equity' | 'mf' | ...)
    folio: str | None = None  # MF folio number, informational


@dataclass(frozen=True, slots=True)
class Position:
    symbol: str
    exchange: str
    qty: float
    average_price: float
    last_price: float | None
    product: str


@dataclass(frozen=True, slots=True)
class Trade:
    symbol: str
    exchange: str
    side: str  # 'buy' | 'sell'
    qty: float
    price: float
    fees: float
    executed_at: datetime
    external_order_id: str


@dataclass(frozen=True, slots=True)
class SipCommitment:
    """A recurring investment instruction — powers upcoming-debit forecasting."""

    external_id: str
    symbol: str
    name: str
    amount: float
    frequency: str
    next_instalment: date | None
    status: str


class BrokerAdapter(Protocol):
    vendor: str

    def login_url(self) -> str: ...
    def exchange_token(self, request_token: str) -> Credentials: ...
    def fetch_holdings(self, creds: Credentials) -> list[Holding]: ...
    def fetch_mf_holdings(self, creds: Credentials) -> list[Holding]: ...
    def fetch_sips(self, creds: Credentials) -> list[SipCommitment]: ...
    def fetch_cash(self, creds: Credentials) -> float | None: ...
    def fetch_profile_name(self, creds: Credentials) -> str | None: ...
    def fetch_positions(self, creds: Credentials) -> list[Position]: ...
    def fetch_orders(self, creds: Credentials, since: date) -> list[Trade]: ...
