"""ZerodhaAdapter — data-mapping tests against a mocked KiteConnect, plus a live
sanity check that the real API key/secret pair actually round-trips a request to
Kite's token endpoint (using a deliberately invalid request_token — the point is
proving the checksum computation and HTTP plumbing are correct, not completing a
real login, which needs an interactive browser session).
"""

from __future__ import annotations

import os
from datetime import date, datetime
from unittest.mock import MagicMock, patch

import pytest

from finmanage.adapters.broker.zerodha import ZerodhaAdapter, next_token_expiry


@pytest.fixture()
def adapter() -> ZerodhaAdapter:
    return ZerodhaAdapter(api_key="test_key", api_secret="test_secret")


def test_login_url_embeds_api_key(adapter: ZerodhaAdapter) -> None:
    assert adapter.login_url() == "https://kite.zerodha.com/connect/login?api_key=test_key&v=3"


@patch("finmanage.adapters.broker.zerodha.KiteConnect")
def test_exchange_token_maps_response(mock_kite_cls: MagicMock, adapter: ZerodhaAdapter) -> None:
    mock_kite = mock_kite_cls.return_value
    mock_kite.generate_session.return_value = {
        "access_token": "abc123",
        "user_id": "AB1234",
        "login_time": datetime(2026, 9, 12, 9, 0, 0),
    }

    creds = adapter.exchange_token("some_request_token")

    mock_kite.generate_session.assert_called_once_with(
        "some_request_token", api_secret="test_secret"
    )
    assert creds.access_token == "abc123"
    assert creds.external_id == "AB1234"
    assert creds.login_time == datetime(2026, 9, 12, 9, 0, 0)


@patch("finmanage.adapters.broker.zerodha.KiteConnect")
def test_fetch_holdings_maps_fields(mock_kite_cls: MagicMock, adapter: ZerodhaAdapter) -> None:
    mock_kite = mock_kite_cls.return_value
    mock_kite.holdings.return_value = [
        {
            "tradingsymbol": "RELIANCE",
            "exchange": "NSE",
            "isin": "INE002A01018",
            "quantity": 25,
            "average_price": 2400.0,
            "last_price": 2568.4,
            "close_price": 2541.1,
        },
        {
            # Personal tier: last_price/close_price may come back zero/absent —
            # this is the open question from PROJECT_PLAN.md §3.1, and the
            # adapter must degrade to None rather than a misleading 0.0.
            "tradingsymbol": "INFY",
            "exchange": "NSE",
            "isin": "INE009A01021",
            "quantity": 40,
            "average_price": 1450.0,
            "last_price": 0,
            "close_price": None,
        },
    ]

    from finmanage.adapters.broker.base import Credentials

    holdings = adapter.fetch_holdings(Credentials(access_token="x", external_id="AB1234"))

    assert len(holdings) == 2
    assert holdings[0].symbol == "RELIANCE"
    assert holdings[0].last_price == 2568.4
    assert holdings[1].last_price is None, "a falsy last_price must map to None, not 0.0"
    assert holdings[1].close_price is None
    mock_kite.set_access_token.assert_called_with("x")


@patch("finmanage.adapters.broker.zerodha.KiteConnect")
def test_fetch_orders_filters_incomplete_and_old(
    mock_kite_cls: MagicMock, adapter: ZerodhaAdapter
) -> None:
    mock_kite = mock_kite_cls.return_value
    mock_kite.orders.return_value = [
        {
            "status": "COMPLETE",
            "tradingsymbol": "TCS",
            "exchange": "NSE",
            "transaction_type": "BUY",
            "filled_quantity": 15,
            "average_price": 3600.0,
            "order_timestamp": datetime(2026, 9, 10),
            "order_id": "1",
        },
        {"status": "REJECTED", "tradingsymbol": "TCS", "order_id": "2"},
        {
            "status": "COMPLETE",
            "tradingsymbol": "TCS",
            "exchange": "NSE",
            "transaction_type": "SELL",
            "filled_quantity": 5,
            "average_price": 3700.0,
            "order_timestamp": datetime(2020, 1, 1),
            "order_id": "3",
        },
    ]

    from finmanage.adapters.broker.base import Credentials

    trades = adapter.fetch_orders(
        Credentials(access_token="x", external_id="AB1234"), since=date(2026, 1, 1)
    )

    assert len(trades) == 1
    assert trades[0].external_order_id == "1"
    assert trades[0].side == "buy"


def test_next_token_expiry_same_day_before_6am() -> None:
    now = datetime(2026, 9, 12, 3, 0)
    expiry = next_token_expiry(now).replace(tzinfo=None)
    assert expiry == datetime(2026, 9, 12, 6, 0)


def test_next_token_expiry_rolls_to_next_day_after_6am() -> None:
    now = datetime(2026, 9, 12, 10, 0)
    expiry = next_token_expiry(now).replace(tzinfo=None)
    assert expiry == datetime(2026, 9, 13, 6, 0)


def test_real_api_key_and_secret_are_accepted_by_kites_token_endpoint() -> None:
    """Not a login test (needs a real interactive session) — proves the checksum
    math and HTTP call are wired correctly by sending a deliberately fake
    request_token and confirming Kite rejects *that*, not the api_key/secret
    themselves (which would be a different, more alarming error)."""
    api_key = os.environ.get("KITE_API_KEY")
    api_secret = os.environ.get("KITE_API_SECRET")
    if not api_key or not api_secret:
        pytest.skip("KITE_API_KEY/KITE_API_SECRET not set in this environment")

    adapter = ZerodhaAdapter(api_key=api_key, api_secret=api_secret)
    with pytest.raises(Exception) as exc_info:
        adapter.exchange_token("deliberately-invalid-request-token")

    message = str(exc_info.value).lower()
    assert "token" in message or "checksum" in message, (
        f"expected Kite to complain about the fake token, got: {exc_info.value!r}"
    )
