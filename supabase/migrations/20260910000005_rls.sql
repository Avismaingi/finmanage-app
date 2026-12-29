-- ════════════════════════════════════════════════════════════════════════════
-- 0005 RLS — every table. See docs/IMPLEMENTATION_PLAN.md §4.6.
--
--   * user-owned tables            → owner can select/insert/update/delete own rows
--   * account-scoped tables        → same, via a join to accounts
--   * shared reference data        → any authenticated user may read; only the
--                                    service role (which bypasses RLS) may write
--
-- The worker uses the service-role key and is therefore exempt; it is the only
-- writer of financial data.
-- ════════════════════════════════════════════════════════════════════════════

-- ── user-owned ───────────────────────────────────────────────────────────
alter table accounts             enable row level security;
alter table oauth_states         enable row level security;
alter table categories           enable row level security;
alter table merchant_rules       enable row level security;
alter table reports              enable row level security;
alter table user_concept_state   enable row level security;
alter table podcast_feeds        enable row level security;
alter table push_subscriptions   enable row level security;
alter table ingestion_runs       enable row level security;

create policy owner_all on accounts
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on oauth_states
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- categories: system rows (user_id is null) are world-readable; user rows are private
create policy read_system_or_own on categories
  for select using (is_system or user_id = (select auth.uid()));
create policy write_own on categories
  for all using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on merchant_rules
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on reports
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on user_concept_state
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on podcast_feeds
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_all on push_subscriptions
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy owner_read on ingestion_runs
  for select using (user_id = (select auth.uid()));

-- ── account-scoped ───────────────────────────────────────────────────────
alter table credentials          enable row level security;
alter table holdings_snapshots   enable row level security;
alter table trades               enable row level security;
alter table transactions         enable row level security;
alter table card_statements      enable row level security;

create policy owner_via_account on credentials
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

create policy owner_via_account on holdings_snapshots
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

create policy owner_via_account on trades
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

create policy owner_via_account on transactions
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

create policy owner_via_account on card_statements
  using (account_id in (select id from accounts where user_id = (select auth.uid())))
  with check (account_id in (select id from accounts where user_id = (select auth.uid())));

-- report_impacts: readable when the parent report is yours
alter table report_impacts enable row level security;
create policy owner_via_report on report_impacts
  for select using (report_id in (select id from reports where user_id = (select auth.uid())));

-- ── shared reference data: authenticated read, no client write ────────────
alter table instruments   enable row level security;
alter table prices_daily  enable row level security;
alter table news_items    enable row level security;
alter table concepts      enable row level security;

create policy auth_read on instruments  for select to authenticated using (true);
create policy auth_read on prices_daily for select to authenticated using (true);
create policy auth_read on news_items   for select to authenticated using (true);
create policy auth_read on concepts     for select to authenticated using (true);
