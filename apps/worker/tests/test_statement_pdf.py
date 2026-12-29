"""PDF decrypt utility — proves we can open password-protected statement PDFs.

Uses a synthetic AES-encrypted PDF built in-test (same standard security scheme,
V4/R4, that BoB/SBI use), so no real statement or secret is committed.
"""

from __future__ import annotations

import io

import pytest

pikepdf = pytest.importorskip("pikepdf")

from finmanage.adapters.statement.pdf import (  # noqa: E402
    PdfDecryptError,
    decrypt_pdf,
    is_encrypted,
    open_pdf,
)


def _plain_pdf() -> bytes:
    pdf = pikepdf.Pdf.new()
    pdf.add_blank_page(page_size=(300, 300))
    buf = io.BytesIO()
    pdf.save(buf)
    return buf.getvalue()


def _encrypt(data: bytes, password: str) -> bytes:
    with pikepdf.open(io.BytesIO(data)) as pdf:
        buf = io.BytesIO()
        pdf.save(buf, encryption=pikepdf.Encryption(owner=password, user=password, R=4))
        return buf.getvalue()


def test_is_encrypted_distinguishes_locked_from_plain() -> None:
    plain = _plain_pdf()
    assert is_encrypted(plain) is False
    assert is_encrypted(_encrypt(plain, "s3cret")) is True


def test_decrypt_pdf_opens_with_correct_password() -> None:
    enc = _encrypt(_plain_pdf(), "s3cret")
    out = decrypt_pdf(enc, "s3cret")
    assert is_encrypted(out) is False  # the decrypted copy has no /Encrypt


def test_decrypt_pdf_rejects_wrong_password() -> None:
    enc = _encrypt(_plain_pdf(), "s3cret")
    with pytest.raises(PdfDecryptError, match="incorrect PDF password"):
        decrypt_pdf(enc, "nope")


def test_open_pdf_requires_password_for_encrypted() -> None:
    enc = _encrypt(_plain_pdf(), "s3cret")
    with pytest.raises(PdfDecryptError, match="password-protected"):
        open_pdf(enc, None)
    assert is_encrypted(open_pdf(enc, "s3cret")) is False
    # a plain PDF passes straight through
    assert is_encrypted(open_pdf(_plain_pdf(), None)) is False
