-- Phase 3: card "ending 1234" on a transaction. The account already identifies
-- the card, but storing last4 per-row supports display ("HDFC ··1234") and a
-- future multiple-cards-per-account model without a data migration then.
alter table transactions
  add column if not exists last4 text;
