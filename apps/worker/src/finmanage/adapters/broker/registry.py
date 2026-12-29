"""Broker adapter registry. Adding a second broker is additive here only."""

from __future__ import annotations

from finmanage.config import get_settings

from .base import BrokerAdapter
from .zerodha import ZerodhaAdapter


def get_broker_adapter(vendor: str) -> BrokerAdapter:
    if vendor == "zerodha":
        settings = get_settings()
        return ZerodhaAdapter(settings.kite_api_key, settings.kite_api_secret)
    raise ValueError(f"no broker adapter registered for vendor={vendor!r}")
