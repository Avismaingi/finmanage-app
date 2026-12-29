-- Kite's holdings response carries `close_price` (previous close) alongside
-- `last_price`. Confirmed live on the Personal (free) tier — see the note in
-- docs/PROJECT_PLAN.md §3.1. Storing it gives day-change without needing any
-- external price source, which Phase 2 had assumed would be required.

alter table holdings_snapshots
  add column if not exists close_price numeric(20, 4),
  add column if not exists day_change numeric(20, 2);
