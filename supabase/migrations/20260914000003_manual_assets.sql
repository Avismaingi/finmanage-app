-- manual_assets — holdings no API or mailbox can tell us about.
--
-- Net worth was portfolio + bank balances, which silently valued a PPF account,
-- a fixed deposit or physical gold at zero. Those are often the largest, dullest
-- part of an Indian household's balance sheet, and nothing in Zerodha or the
-- inbox reports them: PPF lives with the bank/post office, an FD's value accrues
-- quietly, and gold has no statement at all.
--
-- Deliberately NOT modelled as an `account`: an account is something we *sync*,
-- with credentials, a status and a last-synced time. These are typed by hand and
-- go stale silently, so they are their own thing and carry their own as-of date —
-- the UI leans on that to say how old a figure is rather than implying it is live.
create table manual_assets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  label      text not null,                      -- "PPF — SBI", "FD 5yr @7.1%"
  kind       text not null default 'other',      -- ppf | epf | fd | gold | property | other
  amount     numeric(20, 2) not null,
  as_of_date date not null default current_date,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index manual_assets_user_idx on manual_assets (user_id);
create trigger manual_assets_updated_at before update on manual_assets
  for each row execute function public.set_updated_at();

alter table manual_assets enable row level security;
create policy owner_all on manual_assets
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
