"""Statement parser registry + dispatch (mirrors adapters/email/registry)."""

from __future__ import annotations

from .base import StatementDoc, StatementParser
from .parsers.axis_cc import AxisCardStatementParser
from .parsers.bob import BobStatementParser
from .parsers.hdfc_cc import HdfcCardStatementParser
from .parsers.hdfc_savings import HdfcSavingsStatementParser
from .parsers.icici_cc import IciciCardStatementParser
from .parsers.sbi import SbiStatementParser

# Registration order = match priority. matches() gate on sender + subject, and the
# subjects are distinct ("credit card statement" vs "combined email statement" vs
# the savings-bank statements), so order is safe.
PARSERS: tuple[StatementParser, ...] = (
    BobStatementParser(),
    SbiStatementParser(),
    HdfcCardStatementParser(),
    HdfcSavingsStatementParser(),
    IciciCardStatementParser(),
    AxisCardStatementParser(),
)


def find_parser(doc: StatementDoc) -> StatementParser | None:
    for parser in PARSERS:
        if parser.matches(doc):
            return parser
    return None
