-- Seed data: system spend categories + a starter concept set.
-- Applied by `supabase db reset`. Safe to re-run (idempotent on name/slug).

-- ── system categories (CRED-style top level) ─────────────────────────────
insert into categories (name, icon, is_system) values
  ('Food & Dining',   'utensils-crossed', true),
  ('Groceries',       'shopping-basket',  true),
  ('Transport',       'car',              true),
  ('Shopping',        'shopping-bag',     true),
  ('Bills & Utilities','receipt',         true),
  ('Rent & Housing',  'house',            true),
  ('Health',          'heart-pulse',      true),
  ('Entertainment',   'clapperboard',     true),
  ('Subscriptions',   'repeat',           true),
  ('Travel',          'plane',            true),
  ('Investments',     'trending-up',      true),
  ('Transfers',       'arrow-left-right', true),
  ('Income',          'banknote',         true),
  ('Fees & Charges',  'badge-percent',    true),
  ('Cash',            'wallet',           true),
  ('Uncategorised',   'circle-help',      true)
on conflict (name) where is_system do nothing;

-- ── starter concepts for the Learn track ────────────────────────────────
insert into concepts (slug, title, body_md, audio_blurb, level, prerequisites) values
  ('what-is-a-stock', 'What is a stock?',
   'A stock is a unit of ownership in a company...', 'A stock is a slice of a company you can own.', 1, '{}'),
  ('nav-and-mutual-funds', 'NAV and mutual funds',
   'Net Asset Value is the per-unit price of a mutual fund...', 'NAV is the price of one unit of a mutual fund, set once a day.', 1, '{what-is-a-stock}'),
  ('xirr-vs-absolute-return', 'XIRR vs absolute return',
   'Absolute return ignores time; XIRR accounts for when each rupee went in...', 'XIRR is your real annualised return once you account for timing.', 2, '{nav-and-mutual-funds}'),
  ('portfolio-concentration', 'Concentration risk',
   'When one holding or sector dominates your portfolio...', 'If one stock is a big chunk of your portfolio, its bad day is your bad day.', 2, '{what-is-a-stock}'),
  ('repo-rate', 'The RBI repo rate',
   'The rate at which the RBI lends to banks, and why it moves markets...', 'The repo rate is what the RBI charges banks to borrow; when it moves, loans and markets follow.', 2, '{}')
on conflict (slug) do nothing;
