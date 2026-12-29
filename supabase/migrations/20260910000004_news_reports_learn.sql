-- ════════════════════════════════════════════════════════════════════════════
-- 0004 news / reports / learn / ops — news_items (shared), reports,
-- report_impacts, concepts (shared), user_concept_state, podcast_feeds,
-- push_subscriptions, ingestion_runs.
-- ════════════════════════════════════════════════════════════════════════════

create table news_items (
  id           uuid primary key default gen_random_uuid(),
  source       text not null,
  url          text not null,
  title        text not null,
  summary      text,
  published_at timestamptz not null,
  tickers      text[] not null default '{}',
  topics       text[] not null default '{}',
  sentiment    numeric(3, 2),
  raw_hash     text not null unique,
  created_at   timestamptz not null default now()
);
create index news_items_published_idx on news_items (published_at desc);
create index news_items_tickers_idx on news_items using gin (tickers);

create table reports (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  report_date    date not null,
  kind           report_kind not null default 'daily',
  headline       text,
  body_md        text,
  script_text    text,
  audio_ref      text,                                  -- Storage key
  duration_s     int,
  holdings_as_of date,                                  -- honesty about staleness
  status         report_status not null default 'pending',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, report_date, kind)
);
create index reports_user_date_idx on reports (user_id, report_date desc);
create trigger reports_updated_at before update on reports
  for each row execute function public.set_updated_at();

create table report_impacts (
  id            uuid primary key default gen_random_uuid(),
  report_id     uuid not null references reports (id) on delete cascade,
  news_item_id  uuid not null references news_items (id) on delete cascade,
  instrument_id uuid references instruments (id) on delete set null,   -- null = whole-portfolio impact
  direction     text check (direction in ('positive', 'negative', 'neutral')),
  note          text,
  -- PG15: treat null instrument_id as a single value so the triple stays unique
  unique nulls not distinct (report_id, news_item_id, instrument_id)
);
create index report_impacts_report_idx on report_impacts (report_id);

create table concepts (
  id            uuid primary key default gen_random_uuid(),
  slug          text unique not null,
  title         text not null,
  body_md       text not null,
  audio_blurb   text,                                   -- 60s version for the podcast
  level         int not null default 1,
  prerequisites text[] not null default '{}',
  created_at    timestamptz not null default now()
);

create table user_concept_state (
  user_id    uuid not null references auth.users (id) on delete cascade,
  concept_id uuid not null references concepts (id) on delete cascade,
  status     text not null default 'unseen',            -- unseen | seen | learned
  seen_at    timestamptz,
  quiz_score numeric(4, 2),
  primary key (user_id, concept_id)
);

create table podcast_feeds (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  token      text not null unique,                      -- >= 32 bytes random, rotatable
  created_at timestamptz not null default now(),
  rotated_at timestamptz
);

create table push_subscriptions (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh   text not null,
  auth     text not null,
  created_at timestamptz not null default now()
);

create table ingestion_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete cascade,
  source      text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      run_status not null default 'running',
  items_in    int not null default 0,
  items_new   int not null default 0,
  error       text
);
create index ingestion_runs_source_idx on ingestion_runs (source, started_at desc);
