"""Axis Bank Vistara credit-card statement parser (cc.statements@axisbank.com).

    PAYMENT SUMMARY
    Total Due  Min Due  Statement Period          Payment Due Date  Gen Date
    0.00       0.00     24/12/2025 - 22/01/2026   11/02/2026        22/01/2026
    Credit Card Number 123456******5555
    DATE        TRANSACTION DETAILS  MERCHANT CATEGORY   AMOUNT (Rs.)
    28/12/2025  AIRINDIAWEB INR,BARODA AIRLINES          5,000.00 Cr

No running balance — direction is the Cr/Dr suffix (Cr = payment/credit).
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from finmanage.adapters.email.base import ParsedTxn
from finmanage.spend.models import Direction

from ..base import ParsedStatement, StatementDoc

_CARD_RE = re.compile(r"\d{6}\*{4,}(\d{4})")
# The values row under PAYMENT SUMMARY: total, min, period start - end, due date,
# gen date. Both amounts carry a Dr/Cr suffix whenever they are non-zero:
#
#     0.00       0.00       24/08/2025 - 22/09/2025  12/10/2025  22/09/2025
#     1,200.00 Dr 100.00 Dr 24/07/2025 - 22/08/2025  11/09/2025  22/08/2025
#
# Without the optional suffix this only matched the zero-due months, so every
# Axis statement that actually owed money was silently dropped — the card looked
# permanently paid off while its real dues never landed.
_SUMMARY_RE = re.compile(
    r"([\d,]+\.\d{2})\s*(?:Dr|Cr)?\s+([\d,]+\.\d{2})\s*(?:Dr|Cr)?\s+"
    r"(\d{2}/\d{2}/\d{4})\s*-\s*(\d{2}/\d{2}/\d{4})\s+"
    r"(\d{2}/\d{2}/\d{4})\s+(\d{2}/\d{2}/\d{4})",
    re.IGNORECASE,
)
_TXN_RE = re.compile(r"^(\d{2}/\d{2}/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s*(Cr|Dr)?\s*$")


class AxisCardStatementParser:
    vendor = "axis"
    # `_cc` for consistency with hdfc_cc/icici_cc: secret_key names a *password*,
    # and a bank's card and savings statements use different ones. Axis has only a
    # card parser today, so bare "axis" worked — but it would collide the day an
    # Axis savings parser lands, which is exactly what hdfc/hdfc_cc exists to avoid.
    secret_key = "axis_cc"
    # The vendor string is bound into the stored secret's AES-GCM associated data
    # (`db.queries._statement_aad`), so a password saved under the old key cannot
    # simply be re-pointed — the ciphertext would fail authentication. Reading the
    # old key as a fallback means the rename costs the user nothing.
    legacy_secret_keys = ("axis",)

    def matches(self, doc: StatementDoc) -> bool:
        # Match the bank NAME, never a domain — Axis moved these from
        # cc.statements@axisbank.com to cc.statements@axis.bank.in during 2026,
        # and "axisbank" silently stopped matching the new address.
        sender = doc.from_addr.lower()
        return "axis" in sender and "card statement" in doc.subject.lower()

    def parse(self, pages: list[str]) -> ParsedStatement:
        text = "\n".join(pages)
        card_m = _CARD_RE.search(text)
        sm = _SUMMARY_RE.search(text)

        period_start = period_end = due_date = None
        total_due = min_due = None
        if sm:
            total_due = _dec(sm.group(1))
            min_due = _dec(sm.group(2))
            period_start = _d(sm.group(3))
            period_end = _d(sm.group(4))
            due_date = _d(sm.group(5))

        return ParsedStatement(
            vendor=self.vendor,
            account_number=card_m.group(1) if card_m else None,
            account_kind="credit_card",
            txns=self._parse_txns(text.splitlines()),
            period_start=period_start,
            period_end=period_end,
            total_due=total_due,
            min_due=min_due,
            due_date=due_date,
        )

    def _parse_txns(self, lines: list[str]) -> list[ParsedTxn]:
        txns: list[ParsedTxn] = []
        for ln in lines:
            m = _TXN_RE.match(ln.strip())
            if not m:
                continue
            amount = _dec(m.group(3))
            if amount is None:
                continue
            try:
                txn_at = datetime.strptime(m.group(1), "%d/%m/%Y")
            except ValueError:
                continue
            is_credit = m.group(4) == "Cr"
            txns.append(
                ParsedTxn(
                    amount=amount,
                    direction=Direction.CREDIT if is_credit else Direction.DEBIT,
                    merchant_raw=re.sub(r"\s+", " ", m.group(2)).strip()[:80] or "Unknown",
                    txn_at=txn_at,
                    last4=None,
                    channel="credit_card",
                )
            )
        return txns


def _d(s: str) -> date | None:
    try:
        return datetime.strptime(s.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


def _dec(s: str) -> Decimal | None:
    try:
        return Decimal(s.replace(",", ""))
    except InvalidOperation:
        return None
