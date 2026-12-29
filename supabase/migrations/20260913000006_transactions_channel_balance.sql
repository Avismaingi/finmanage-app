-- Phase 3: channel differentiation + balance capture (user request).
--   channel         — how the money moved: 'credit_card' | 'upi' | 'imps' |
--                     'neft' | 'rtgs' | 'pos' | 'atm' | 'transfer'. NULL for rows
--                     ingested before this column existed.
--   running_balance — the "Available balance" many bank-account alerts include,
--                     as-of this transaction. India has no free per-account balance
--                     API, so this scraped figure is our best "total balance" signal.
alter table transactions
  add column if not exists channel text,
  add column if not exists running_balance numeric(14, 2);

-- Backfill: every transaction already stored came from a credit-card alert.
update transactions set channel = 'credit_card' where channel is null;
