-- merchant_rules: key a learned rule on the normalised merchant, not a regex.
--
-- The table was seeded (migration 0003) expecting hand-written regexes over
-- `merchant_raw`. In practice the rules we want are learned from a correction the
-- user already made, and the thing that identifies a merchant is `merchant_key`
-- (spend/reconcile.py) — the same normalisation reconciliation trusts. Keying on
-- it means a rule learned from "ZOMATO" also catches the statement's
-- "ZOMATONEW DELHI", because both reduce to "zomato".
--
-- `pattern` becomes optional: a regex rule is still expressible, it is just no
-- longer the only shape.
alter table merchant_rules alter column pattern drop not null;
alter table merchant_rules add column merchant_key text;

-- One rule per merchant per user — a newer correction replaces the older one.
--
-- NOT a partial index. `on conflict (user_id, merchant_key)` cannot infer a
-- partial index, so `where merchant_key is not null` made every upsert fail with
-- "no unique or exclusion constraint matching the ON CONFLICT specification".
-- A plain unique index is equivalent here anyway: Postgres treats NULLs as
-- distinct, so legacy regex rules (merchant_key null) stay unconstrained.
create unique index merchant_rules_user_merchant_key_idx
  on merchant_rules (user_id, merchant_key);

comment on column merchant_rules.merchant_key is
  'Normalised merchant (spend.reconcile.merchant_key) this rule matches. '
  'Mirrors transactions.merchant_normalized, so matching is a plain equality.';
