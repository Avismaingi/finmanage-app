"""GmailAuth — URL construction and code exchange (httpx mocked, no network)."""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock, patch

import pytest

from finmanage.adapters.email import gmail_client
from finmanage.adapters.email.gmail_auth import GmailAuth, GmailAuthError


def auth() -> GmailAuth:
    return GmailAuth("cid", "secret", "http://localhost:3000/api/google/callback")


def test_auth_url_has_offline_access_and_readonly_scope() -> None:
    url = auth().auth_url(state="xyz")
    assert url.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert "access_type=offline" in url
    assert "prompt=consent" in url
    assert "gmail.readonly" in url
    assert "state=xyz" in url
    assert "client_id=cid" in url


def _resp(status_code: int, payload: dict[str, Any]) -> MagicMock:
    r = MagicMock()
    r.status_code = status_code
    r.json.return_value = payload
    r.text = str(payload)
    return r


@patch("finmanage.adapters.email.gmail_auth.httpx.Client")
def test_exchange_code_returns_refresh_token_and_email(mock_client_cls: MagicMock) -> None:
    client = mock_client_cls.return_value.__enter__.return_value
    client.post.return_value = _resp(
        200, {"access_token": "at", "refresh_token": "rt", "expires_in": 3600}
    )
    client.get.return_value = _resp(200, {"email": "you@gmail.com"})

    creds = auth().exchange_code("the-code")

    assert creds.refresh_token == "rt"
    assert creds.access_token == "at"
    assert creds.email == "you@gmail.com"
    # exchange must be an authorization_code grant with our redirect
    _, kwargs = client.post.call_args
    assert kwargs["data"]["grant_type"] == "authorization_code"
    assert kwargs["data"]["code"] == "the-code"


@patch("finmanage.adapters.email.gmail_auth.httpx.Client")
def test_missing_refresh_token_raises(mock_client_cls: MagicMock) -> None:
    client = mock_client_cls.return_value.__enter__.return_value
    client.post.return_value = _resp(200, {"access_token": "at", "expires_in": 3600})
    with pytest.raises(GmailAuthError, match="refresh_token"):
        auth().exchange_code("the-code")


@patch("finmanage.adapters.email.gmail_auth.httpx.Client")
def test_token_endpoint_error_raises(mock_client_cls: MagicMock) -> None:
    client = mock_client_cls.return_value.__enter__.return_value
    client.post.return_value = _resp(400, {"error": "invalid_grant"})
    with pytest.raises(GmailAuthError, match="token exchange failed"):
        auth().exchange_code("bad-code")


# ── incremental fetch (P3-2c) ───────────────────────────────────────────────


def test_history_expiry_is_reported_not_raised(monkeypatch: pytest.MonkeyPatch) -> None:
    """Gmail drops history after about a week and 404s a stale cursor.

    That is the normal case here — the token is Testing-mode and reconnected
    weekly — so it must surface as "fall back to a dated scan", never as a
    failure. Raising would mean losing every transaction since the last sync.
    """
    monkeypatch.setattr(gmail_client, "_access_token", lambda *a, **k: "tok")

    class _Resp:
        status_code = 404
        text = "not found"

        @staticmethod
        def json() -> dict[str, object]:
            return {}

    class _Client:
        def __enter__(self) -> _Client:
            return self

        def __exit__(self, *exc: object) -> None:
            return None

        def get(self, *a: object, **k: object) -> _Resp:
            return _Resp()

    monkeypatch.setattr(gmail_client.httpx, "Client", lambda *a, **k: _Client())

    result = gmail_client.fetch_history_ids(
        client_id="c", client_secret="s", refresh_token="r", start_history_id="123"
    )
    assert result.expired is True
    assert result.message_ids == []


def test_history_collects_added_ids_without_duplicates(monkeypatch: pytest.MonkeyPatch) -> None:
    """Gmail can repeat a message id across history records."""
    monkeypatch.setattr(gmail_client, "_access_token", lambda *a, **k: "tok")

    payload = {
        "history": [
            {"messagesAdded": [{"message": {"id": "m1"}}, {"message": {"id": "m2"}}]},
            {"messagesAdded": [{"message": {"id": "m2"}}]},
        ],
        "historyId": "999",
    }

    class _Resp:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return payload

    class _Client:
        def __enter__(self) -> _Client:
            return self

        def __exit__(self, *exc: object) -> None:
            return None

        def get(self, *a: object, **k: object) -> _Resp:
            return _Resp()

    monkeypatch.setattr(gmail_client.httpx, "Client", lambda *a, **k: _Client())

    result = gmail_client.fetch_history_ids(
        client_id="c", client_secret="s", refresh_token="r", start_history_id="1"
    )
    assert result.message_ids == ["m1", "m2"]
    assert result.history_id == "999"
    assert result.expired is False
