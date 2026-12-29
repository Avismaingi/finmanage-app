"""Gmail OAuth2 — build the consent URL and exchange the code for a refresh token.

Direct OAuth2 over httpx; the heavy google-api SDK is only needed later for
message fetching, not for auth. Scope is ``gmail.readonly`` (plus openid/email to
learn which address connected). The refresh token is what we persist (encrypted);
access tokens are short-lived and re-minted from it.

Reminder (PROJECT_PLAN.md §3.3): with the consent screen in *Testing* status a
refresh token expires after 7 days. That's an accepted limitation for a single
local user until the app is deployed and the screen is published.
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo"

GMAIL_SCOPES = (
    "https://www.googleapis.com/auth/gmail.readonly",
    "openid",
    "email",
)


class GmailAuthError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class GoogleCredentials:
    email: str
    refresh_token: str
    access_token: str
    expires_in: int


class GmailAuth:
    def __init__(self, client_id: str, client_secret: str, redirect_uri: str) -> None:
        self._client_id = client_id
        self._client_secret = client_secret
        self._redirect_uri = redirect_uri

    def auth_url(self, state: str) -> str:
        params = {
            "client_id": self._client_id,
            "redirect_uri": self._redirect_uri,
            "response_type": "code",
            "scope": " ".join(GMAIL_SCOPES),
            "access_type": "offline",  # ask for a refresh token
            "prompt": "consent",  # force a refresh token even on re-consent
            "state": state,
        }
        return f"{_AUTH_ENDPOINT}?{urlencode(params)}"

    def exchange_code(self, code: str) -> GoogleCredentials:
        with httpx.Client(timeout=15) as client:
            token_resp = client.post(
                _TOKEN_ENDPOINT,
                data={
                    "code": code,
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                    "redirect_uri": self._redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            if token_resp.status_code != 200:
                raise GmailAuthError(
                    f"token exchange failed: {token_resp.status_code} {token_resp.text[:200]}"
                )
            token = token_resp.json()
            refresh_token = token.get("refresh_token")
            access_token = token.get("access_token")
            if not refresh_token or not access_token:
                # No refresh_token usually means the user already consented and
                # Google withheld it — prompt=consent above is meant to prevent that.
                raise GmailAuthError("no refresh_token in Google's response (re-consent required)")

            info_resp = client.get(
                _USERINFO_ENDPOINT, headers={"Authorization": f"Bearer {access_token}"}
            )
            email = info_resp.json().get("email", "") if info_resp.status_code == 200 else ""

        return GoogleCredentials(
            email=email,
            refresh_token=refresh_token,
            access_token=access_token,
            expires_in=int(token.get("expires_in", 3600)),
        )
