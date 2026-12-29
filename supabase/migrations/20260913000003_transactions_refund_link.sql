-- Phase 3: link a refund/reversal credit to the debit it reverses, rather than
-- silently netting them (IMPLEMENTATION_PLAN.md §5.3 rule 4). Nullable — most
-- transactions reverse nothing.
alter table transactions
  add column if not exists reverses_id uuid references transactions (id) on delete set null;

create index if not exists transactions_reverses_idx on transactions (reverses_id)
  where reverses_id is not null;
