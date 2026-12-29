"""P0-5 acceptance: round-trip works; a wrong key fails closed."""

from __future__ import annotations

import base64
import json
import os

import pytest

from finmanage.crypto import (
    CredentialCipher,
    CryptoConfigError,
    DecryptionError,
    Envelope,
    generate_key_b64,
)

KEY_A = base64.b64encode(bytes(range(32))).decode()
KEY_B = base64.b64encode(bytes(range(32, 64))).decode()


def cipher(
    key_b64: str = KEY_A, version: int = 1, retired: dict[int, str] | None = None
) -> CredentialCipher:
    env = {"FINMANAGE_ENC_KEY": key_b64, "FINMANAGE_ENC_KEY_VERSION": str(version)}
    if retired:
        env["FINMANAGE_ENC_KEYS"] = json.dumps({str(k): v for k, v in retired.items()})
    return CredentialCipher.from_env(env)


def test_round_trip() -> None:
    c = cipher()
    secret = b'{"access_token": "abc123", "public_token": "xyz"}'
    env = c.encrypt(secret)
    assert env.key_version == 1
    assert env.ciphertext != secret
    assert len(env.nonce) == 12
    assert c.decrypt(env) == secret


def test_round_trip_with_aad_binding() -> None:
    c = cipher()
    account_id = b"11111111-1111-1111-1111-111111111111"
    env = c.encrypt(b"token", aad=account_id)
    assert c.decrypt(env, aad=account_id) == b"token"
    # same ciphertext, different account => fails closed
    with pytest.raises(DecryptionError):
        c.decrypt(env, aad=b"22222222-2222-2222-2222-222222222222")


def test_wrong_key_fails_closed() -> None:
    enc = cipher(KEY_A)
    env = enc.encrypt(b"top secret")
    dec = cipher(KEY_B)  # different 32 bytes, same version number
    with pytest.raises(DecryptionError):
        dec.decrypt(env)


def test_tampered_ciphertext_fails_closed() -> None:
    c = cipher()
    env = c.encrypt(b"top secret")
    flipped = bytearray(env.ciphertext)
    flipped[0] ^= 0x01
    with pytest.raises(DecryptionError):
        c.decrypt(Envelope(bytes(flipped), env.nonce, env.key_version))


def test_unknown_key_version_fails_closed() -> None:
    c = cipher()
    env = c.encrypt(b"secret")
    with pytest.raises(DecryptionError):
        c.decrypt(Envelope(env.ciphertext, env.nonce, key_version=99))


def test_key_rotation_decrypts_old_and_new() -> None:
    v1 = cipher(KEY_A, version=1)
    old_env = v1.encrypt(b"written under v1")

    # rotate: v2 active, v1 retired but retained
    v2 = cipher(KEY_B, version=2, retired={1: KEY_A})
    assert v2.decrypt(old_env) == b"written under v1"

    new_env = v2.encrypt(b"written under v2")
    assert new_env.key_version == 2
    assert v2.decrypt(new_env) == b"written under v2"


def test_missing_key_is_config_error() -> None:
    with pytest.raises(CryptoConfigError):
        CredentialCipher.from_env({})


def test_bad_key_length_is_config_error() -> None:
    with pytest.raises(CryptoConfigError):
        CredentialCipher.from_env({"FINMANAGE_ENC_KEY": base64.b64encode(b"too short").decode()})


def test_generate_key_b64_is_32_bytes() -> None:
    assert len(base64.b64decode(generate_key_b64())) == 32


def test_from_real_environ(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FINMANAGE_ENC_KEY", generate_key_b64())
    monkeypatch.setenv("FINMANAGE_ENC_KEY_VERSION", "1")
    os.environ.pop("FINMANAGE_ENC_KEYS", None)
    c = CredentialCipher.from_env()
    assert c.decrypt(c.encrypt(b"x")) == b"x"
