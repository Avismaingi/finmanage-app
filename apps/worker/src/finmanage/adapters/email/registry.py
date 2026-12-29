"""Parser registry + dispatch.

A single entry point (:func:`parse_email`) tries each registered parser's cheap
``matches`` gate and hands the email to the first that claims it. An email no
parser recognises returns ``(None, [])`` — logged upstream as unhandled, never a
crash — which is exactly the signal for "a bank template changed" or "a new bank
to add a parser for".
"""

from __future__ import annotations

from .base import EmailMessage, EmailParser, ParsedTxn
from .parsers.hdfc import HdfcCardParser
from .parsers.hdfc_account import HdfcAccountParser
from .parsers.icici import IciciCardParser

# Registration order = match priority. Kept explicit rather than auto-discovered
# so it's obvious what's wired and easy to reason about in review. The HDFC card
# and account parsers are mutually exclusive on shape, so their order is safe.
PARSERS: tuple[EmailParser, ...] = (
    HdfcCardParser(),
    HdfcAccountParser(),
    IciciCardParser(),
)


def find_parser(msg: EmailMessage) -> EmailParser | None:
    for parser in PARSERS:
        if parser.matches(msg):
            return parser
    return None


def parse_email(msg: EmailMessage) -> tuple[str | None, list[ParsedTxn]]:
    """Returns (vendor, transactions). vendor is None when nothing matched."""
    parser = find_parser(msg)
    if parser is None:
        return None, []
    return parser.vendor, parser.parse(msg)
