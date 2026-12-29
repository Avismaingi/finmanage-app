-- transactions.ledger_seq — position of a row within its source statement ledger.
--
-- A statement PDF carries no intra-day time, so every row parsed from one day
-- lands with the same `txn_at` (and the same `created_at`, being one parse). That
-- made "the account's latest balance" an unstable sort: the dashboard and the
-- cards page picked different rows of a tie and disagreed by a whole transaction
-- (for example Rs 1,50,000 instead of Rs 1,20,000 — the salary credit rather
-- than the transfer that settled after it).
--
-- The ledger itself has the answer: its lines are printed in order. Recording that
-- position makes the day's closing balance recoverable exactly, instead of inferred.
-- NULL for email alerts, which carry a real timestamp and need no sequence.
alter table transactions add column ledger_seq integer;

comment on column transactions.ledger_seq is
  'Zero-based position within the source statement ledger; NULL for email alerts. '
  'Orders rows that share a txn_at so the day''s closing balance is unambiguous.';

create index transactions_acct_day_seq_idx
  on transactions (account_id, txn_at desc, ledger_seq desc);
