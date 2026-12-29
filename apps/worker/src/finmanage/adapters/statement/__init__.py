"""Statement (PDF) ingestion — the path for banks that email monthly e-statements
instead of per-transaction alerts (e.g. SBI, Bank of Baroda).

Flow mirrors the email pipeline: fetch the attachment → decrypt (statements are
password-protected) → parse the transaction table → emit ParsedTxn records with
source=statement, which the reconcile core treats as authoritative (upgrading any
provisional email alerts and de-duping).
"""
