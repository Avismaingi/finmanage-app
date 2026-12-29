-- ════════════════════════════════════════════════════════════════════════════
-- 0002 portfolio — instruments (shared ref data), holdings_snapshots, trades,
-- prices_daily. Daily snapshot rows give a portfolio time series for free.
-- ════════════════════════════════════════════════════════════════════════════

create table instruments (
  id           uuid primary key default gen_random_uuid(),
  isin         text unique,
  symbol       text not null,
  exchange     text,                                    -- NSE / BSE / null for MF
  name         text not null,
  kind         instrument_kind not null,
  sector       text,
  industry     text,
  yahoo_ticker text,                                    -- 'RELIANCE.NS'
  amfi_code    text,                                    -- MF scheme code
  aliases      text[] not null default '{}',            -- for news matching
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index instruments_symbol_idx  on instruments (symbol);
create index instruments_aliases_idx on instruments using gin (aliases);
create trigger instruments_updated_at before update on instruments
  for each row execute function public.set_updated_at();

create table holdings_snapshots (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references accounts (id) on delete cascade,
  instrument_id  uuid not null references instruments (id),
  as_of_date     date not null,
  qty            numeric(20, 4) not null,
  avg_price      numeric(20, 4) not null,
  ltp            numeric(20, 4),
  market_value   numeric(20, 2),
  unrealised_pnl numeric(20, 2),
  source         text not null default 'kite',
  created_at     timestamptz not null default now(),
  unique (account_id, instrument_id, as_of_date)
);
create index holdings_snapshots_acct_date_idx on holdings_snapshots (account_id, as_of_date desc);

create table trades (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references accounts (id) on delete cascade,
  instrument_id    uuid not null references instruments (id),
  side             text not null check (side in ('buy', 'sell')),
  qty              numeric(20, 4) not null,
  price            numeric(20, 4) not null,
  fees             numeric(20, 2) not null default 0,
  executed_at      timestamptz not null,
  external_order_id text,
  created_at       timestamptz not null default now(),
  unique (account_id, external_order_id)
);
create index trades_acct_time_idx on trades (account_id, executed_at desc);

create table prices_daily (
  instrument_id uuid not null references instruments (id) on delete cascade,
  date          date not null,
  open          numeric(20, 4),
  high          numeric(20, 4),
  low           numeric(20, 4),
  close         numeric(20, 4) not null,
  volume        bigint,
  source        text not null,                          -- 'bhavcopy','amfi','yahoo'
  primary key (instrument_id, date)
);
