-- ════════════════════════════════════════════════════════════════════════════
-- 0003 spend — categories, card_statements, transactions, merchant_rules.
-- Reconciliation (alert vs statement) is enforced in the worker; see
-- docs/IMPLEMENTATION_PLAN.md §5.3. dedupe_hash + (account_id) is unique.
-- ════════════════════════════════════════════════════════════════════════════

create table categories (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid references auth.users (id) on delete cascade,   -- null = system category
  name      text not null,
  parent_id uuid references categories (id) on delete set null,
  icon      text,
  is_system boolean not null default false
);
create index categories_user_idx on categories (user_id);
create unique index categories_system_name_uq on categories (name) where is_system;

create table card_statements (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references accounts (id) on delete cascade,
  period_start date not null,
  period_end   date not null,
  total_due    numeric(20, 2) not null,
  min_due      numeric(20, 2),
  due_date     date not null,
  pdf_ref      text,                                    -- Supabase Storage key
  paid_at      timestamptz,
  created_at   timestamptz not null default now(),
  unique (account_id, period_end)
);
create index card_statements_acct_due_idx on card_statements (account_id, due_date);

create table transactions (
  id                  uuid primary key default gen_random_uuid(),
  account_id          uuid not null references accounts (id) on delete cascade,
  txn_at              timestamptz not null,
  amount              numeric(20, 2) not null,
  direction           txn_direction not null,
  merchant_raw        text,
  merchant_normalized text,
  category_id         uuid references categories (id) on delete set null,
  source              txn_source not null,
  source_ref          text,                             -- gmail message_id / statement page
  dedupe_hash         text not null,
  confidence          txn_confidence not null default 'provisional',
  statement_id        uuid references card_statements (id) on delete set null,
  needs_review        boolean not null default false,
  excluded            boolean not null default false,   -- "exclude from budget"
  recurring           boolean not null default false,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (account_id, dedupe_hash)
);
create index transactions_acct_time_idx on transactions (account_id, txn_at desc);
create index transactions_review_idx on transactions (account_id) where needs_review;
create trigger transactions_updated_at before update on transactions
  for each row execute function public.set_updated_at();

create table merchant_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  pattern     text not null,                            -- regex on merchant_raw
  merchant    text not null,
  category_id uuid references categories (id) on delete set null,
  priority    int not null default 100,
  created_at  timestamptz not null default now()
);
create index merchant_rules_user_idx on merchant_rules (user_id, priority);
