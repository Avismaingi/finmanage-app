-- news_matches — why a news item is in your feed.
--
-- `news_items.tickers[]`/`topics[]` (with the existing GIN index) answer "is this
-- relevant to me" fast. They cannot answer "why", and an unexplained match is one
-- you cannot correct: a reader who sees a wrong item has no way to tell whether
-- the company name collided, a theme keyword was too broad, or the feed mis-tagged
-- it. This table records the evidence for each link.
--
-- `reason` holds the literal text that matched ("tata steel", "bullion"), not a
-- score. Matching is deterministic string containment over a normalised alias
-- index (see worker `news/match.py`) — there is no similarity number to report,
-- by design.
create table news_matches (
  id            uuid primary key default gen_random_uuid(),
  news_item_id  uuid not null references news_items (id) on delete cascade,
  instrument_id uuid not null references instruments (id) on delete cascade,
  -- 'name'  — the company's name or ticker appeared (high confidence)
  -- 'theme' — the holding's asset class was discussed (medium; a fund's theme,
  --           not its underlying holdings, which no free source gives us)
  kind          text not null check (kind in ('name', 'theme')),
  reason        text not null,
  created_at    timestamptz not null default now(),
  unique (news_item_id, instrument_id, kind, reason)
);
create index news_matches_item_idx on news_matches (news_item_id);
create index news_matches_instrument_idx on news_matches (instrument_id);

-- Shared reference data, like news_items and instruments: any signed-in user may
-- read, only the service role (which bypasses RLS) writes.
alter table news_matches enable row level security;
create policy read_all on news_matches for select using (auth.role() = 'authenticated');
