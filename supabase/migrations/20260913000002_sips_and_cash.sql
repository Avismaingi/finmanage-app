-- Phase 1 completion: mutual-fund SIP commitments and account cash balances.
-- Both come free from Kite's Personal tier (mf_sips, margins) — see ROADMAP.md P1-11/P1-12.

-- Recurring investment instructions — powers "upcoming debits" forecasting.
create table sips (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references accounts (id) on delete cascade,
  external_id      text not null,                    -- broker's sip_id
  instrument_id    uuid references instruments (id),
  symbol           text not null,
  name             text not null,
  amount           numeric(20, 2) not null,
  frequency        text not null,                    -- monthly | weekly | ...
  next_instalment  date,
  status           text not null,                    -- ACTIVE | PAUSED | ...
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (account_id, external_id)
);
create index sips_account_idx on sips (account_id);
create trigger sips_updated_at before update on sips
  for each row execute function public.set_updated_at();

-- Cash balance snapshots — one row per account per day, like holdings_snapshots.
create table cash_balances (
  account_id uuid not null references accounts (id) on delete cascade,
  as_of_date date not null,
  amount     numeric(20, 2) not null,
  segment    text not null default 'equity',
  primary key (account_id, as_of_date, segment)
);

-- RLS — same account-scoped pattern as the rest (see 20260910000005_rls.sql).
alter table sips           enable row level security;
alter table cash_balances  enable row level security;

create policy owner_via_account on sips
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

create policy owner_via_account on cash_balances
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));
