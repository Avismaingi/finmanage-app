-- ════════════════════════════════════════════════════════════════════════════
-- 0001 core — extensions, enums, updated_at helper, accounts, credentials,
-- oauth_states. See docs/IMPLEMENTATION_PLAN.md §4.
-- ════════════════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";      -- gen_random_uuid()

-- ── updated_at trigger helper ──────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ── enums ─────────────────────────────────────────────────────────────────
create type account_kind    as enum ('broker', 'credit_card', 'bank', 'mf_registrar');
create type account_status   as enum ('connected', 'stale', 'disconnected', 'error');
create type instrument_kind  as enum ('equity', 'etf', 'mf', 'bond', 'gold', 'cash');
create type txn_direction    as enum ('debit', 'credit');
create type txn_source       as enum ('email_alert', 'statement', 'manual', 'broker');
create type txn_confidence   as enum ('provisional', 'confirmed');
create type report_kind      as enum ('daily', 'weekly', 'event');
create type report_status    as enum ('pending', 'composed', 'synthesized', 'published', 'failed');
create type run_status       as enum ('running', 'ok', 'partial', 'failed');

-- ── accounts ─────────────────────────────────────────────────────────────
create table accounts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  vendor         text not null,                         -- 'zerodha','hdfc','icici','cams',...
  kind           account_kind not null,
  display_name   text not null,
  external_id    text,                                  -- client id / card last4
  status         account_status not null default 'disconnected',
  last_synced_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, vendor, external_id)
);
create index accounts_user_idx on accounts (user_id);
create trigger accounts_updated_at before update on accounts
  for each row execute function public.set_updated_at();

-- ── credentials (encrypted blob only — plaintext never stored) ────────────
create table credentials (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references accounts (id) on delete cascade,
  ciphertext  bytea not null,                           -- AES-GCM(payload)
  nonce       bytea not null,
  key_version int not null default 1,
  expires_at  timestamptz,                              -- Kite: next 06:00 IST
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index credentials_account_idx on credentials (account_id);
create trigger credentials_updated_at before update on credentials
  for each row execute function public.set_updated_at();

-- ── oauth_states (CSRF for broker/email OAuth round-trips) ────────────────
create table oauth_states (
  state      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  vendor     text not null,
  created_at timestamptz not null default now()         -- reaped after 10 min
);
