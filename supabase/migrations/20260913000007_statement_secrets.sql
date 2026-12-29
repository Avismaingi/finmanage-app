-- Phase 3 (P3-7): per-(user, bank) e-statement PDF password, encrypted at rest.
--
-- Unlike broker/email credentials (keyed by account_id), a statement password is
-- needed BEFORE we know the account — we must decrypt the PDF to read the account
-- number. So it is keyed by (user_id, vendor). Same AES-256-GCM envelope as
-- `credentials`; the worker (service role) is the only reader.
create table statement_secrets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  vendor      text not null,                            -- 'bob' | 'sbi' | …
  ciphertext  bytea not null,                           -- AES-GCM(password)
  nonce       bytea not null,
  key_version int not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, vendor)
);

create trigger statement_secrets_updated_at before update on statement_secrets
  for each row execute function public.set_updated_at();

alter table statement_secrets enable row level security;
-- Owner may manage their own; the worker uses the service role and bypasses RLS.
create policy owner_all on statement_secrets
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
