"""PDF decryption + text/table extraction for bank e-statements.

Bank statement PDFs are password-protected (BoB/SBI use AES-128, standard security
handler V4/R4). We decrypt with pikepdf (bundles qpdf — handles every standard
scheme robustly), then read text/tables with pdfplumber. Kept separate from the
per-bank parsers so the crypto/IO lives in one place and the parsers stay pure.
"""

from __future__ import annotations

import io

# One statement table: rows of cells, each cell a string or None (pdfplumber shape).
Table = list[list[str | None]]


class PdfDecryptError(RuntimeError):
    """Raised when a PDF can't be opened — wrong/absent password, or corrupt file."""


def is_encrypted(data: bytes) -> bool:
    """True if the PDF has an encryption dictionary (needs a password)."""
    import pikepdf

    try:
        with pikepdf.open(io.BytesIO(data)):
            return False
    except pikepdf.PasswordError:
        return True
    except Exception as exc:
        raise PdfDecryptError(f"cannot inspect PDF: {exc}") from exc


def decrypt_pdf(data: bytes, password: str) -> bytes:
    """Return an unencrypted copy of a password-protected PDF.

    Idempotent on an already-unencrypted PDF (returns it re-saved). Raises
    PdfDecryptError on a wrong password so the caller can prompt for a re-entry
    rather than silently ingesting nothing.
    """
    import pikepdf

    try:
        with pikepdf.open(io.BytesIO(data), password=password) as pdf:
            out = io.BytesIO()
            pdf.save(out)  # saved without the /Encrypt dict
            return out.getvalue()
    except pikepdf.PasswordError as exc:
        raise PdfDecryptError("incorrect PDF password") from exc
    except Exception as exc:
        raise PdfDecryptError(f"failed to open PDF: {exc}") from exc


def open_pdf(data: bytes, password: str | None = None) -> bytes:
    """Decrypt if a password is given (or if the file is encrypted); else pass through."""
    if password:
        return decrypt_pdf(data, password)
    if is_encrypted(data):
        raise PdfDecryptError("PDF is password-protected but no password was supplied")
    return data


def extract_pages_text(data: bytes) -> list[str]:
    """Plain text per page, for parsers that scan line-by-line. Assumes `data` is
    already decrypted (call open_pdf first)."""
    import pdfplumber

    pages: list[str] = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages:
            pages.append(page.extract_text() or "")
    return pages


def extract_tables(data: bytes) -> list[Table]:
    """Every table on every page, as row lists — for grid-style statements. Assumes
    `data` is already decrypted."""
    import pdfplumber

    tables: list[Table] = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages:
            tables.extend(page.extract_tables())
    return tables
