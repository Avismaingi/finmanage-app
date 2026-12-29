"""Credential encryption envelope (P0-5).

Broker and email tokens are stored in the ``credentials`` table as an AES-256-GCM
envelope, never as plaintext. The key lives only in the worker environment.

* ``FINMANAGE_ENC_KEY``          — active key, 32 bytes base64
* ``FINMANAGE_ENC_KEY_VERSION``  — integer version stamped on new ciphertext
* ``FINMANAGE_ENC_KEYS``         — optional JSON ``{"<version>": "<b64 key>"}`` of
                                   retired keys still needed to decrypt old rows

Rotation: generate a new key, bump ``FINMANAGE_ENC_KEY_VERSION``, move the previous
key into ``FINMANAGE_ENC_KEYS``. Re-encrypt lazily on next write.

The Additional Authenticated Data (AAD) binds each ciphertext to its account id so a
row cannot be copied to another account and still decrypt.
"""

from __future__ import annotations

import base64
import json
import os
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

NONCE_BYTES = 12
KEY_BYTES = 32


class CryptoConfigError(RuntimeError):
    """Key material is missing or malformed."""


class DecryptionError(RuntimeError):
    """Ciphertext failed authentication — wrong key, tampering, or AAD mismatch."""


@dataclass(frozen=True, slots=True)
class Envelope:
    """Maps 1:1 to the ``credentials`` columns ``ciphertext``, ``nonce``, ``key_version``."""

    ciphertext: bytes
    nonce: bytes
    key_version: int


def _decode_key(raw: str, *, label: str) -> bytes:
    try:
        key = base64.b64decode(raw, validate=True)
    except (ValueError, base64.binascii.Error) as exc:  # type: ignore[attr-defined]
        raise CryptoConfigError(f"{label} is not valid base64") from exc
    if len(key) != KEY_BYTES:
        raise CryptoConfigError(f"{label} must be {KEY_BYTES} bytes, got {len(key)}")
    return key


class CredentialCipher:
    """AES-256-GCM encrypt/decrypt over a versioned keyring."""

    def __init__(self, keyring: dict[int, bytes], active_version: int) -> None:
        if active_version not in keyring:
            raise CryptoConfigError(f"active key version {active_version} not present in keyring")
        self._keyring = dict(keyring)
        self._active_version = active_version

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> CredentialCipher:
        env = env if env is not None else dict(os.environ)

        active_raw = env.get("FINMANAGE_ENC_KEY")
        if not active_raw:
            raise CryptoConfigError("FINMANAGE_ENC_KEY is not set")
        try:
            active_version = int(env.get("FINMANAGE_ENC_KEY_VERSION", "1"))
        except ValueError as exc:
            raise CryptoConfigError("FINMANAGE_ENC_KEY_VERSION must be an integer") from exc

        keyring: dict[int, bytes] = {
            active_version: _decode_key(active_raw, label="FINMANAGE_ENC_KEY")
        }

        retired = env.get("FINMANAGE_ENC_KEYS")
        if retired:
            try:
                parsed = json.loads(retired)
            except json.JSONDecodeError as exc:
                raise CryptoConfigError("FINMANAGE_ENC_KEYS is not valid JSON") from exc
            for version_str, key_b64 in parsed.items():
                try:
                    version = int(version_str)
                except ValueError as exc:
                    raise CryptoConfigError("FINMANAGE_ENC_KEYS has a non-integer version") from exc
                keyring.setdefault(
                    version, _decode_key(key_b64, label=f"FINMANAGE_ENC_KEYS[{version}]")
                )

        return cls(keyring, active_version)

    @property
    def active_version(self) -> int:
        return self._active_version

    def encrypt(self, plaintext: bytes, *, aad: bytes = b"") -> Envelope:
        nonce = os.urandom(NONCE_BYTES)
        aesgcm = AESGCM(self._keyring[self._active_version])
        ciphertext = aesgcm.encrypt(nonce, plaintext, aad or None)
        return Envelope(ciphertext=ciphertext, nonce=nonce, key_version=self._active_version)

    def decrypt(self, envelope: Envelope, *, aad: bytes = b"") -> bytes:
        key = self._keyring.get(envelope.key_version)
        if key is None:
            raise DecryptionError(f"no key for version {envelope.key_version} in keyring")
        aesgcm = AESGCM(key)
        try:
            return aesgcm.decrypt(envelope.nonce, envelope.ciphertext, aad or None)
        except InvalidTag as exc:
            raise DecryptionError("ciphertext failed authentication") from exc


def generate_key_b64() -> str:
    """Convenience for provisioning: a fresh 32-byte key, base64-encoded."""

    return base64.b64encode(os.urandom(KEY_BYTES)).decode("ascii")
