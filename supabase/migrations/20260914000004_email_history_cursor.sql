-- accounts.gmail_history_id — cursor for incremental email ingestion.
--
-- Ingestion re-listed a rolling 90-day window on every run: correct, but the work
-- scaled with the mailbox rather than with what had changed. Gmail's history API
-- answers "what arrived since X" instead, and this is X.
--
-- NULL means "no cursor": seed one and fall back to a dated scan. Gmail keeps
-- history for roughly a week and 404s once a cursor falls off the end, which is
-- routine here — the Gmail token is in Testing mode and expires weekly — so the
-- dated scan is a normal path, not an error path.
alter table accounts add column gmail_history_id text;

comment on column accounts.gmail_history_id is
  'Gmail historyId last ingested for this email account. NULL, or a cursor Gmail '
  'no longer recognises, means fall back to a dated re-scan.';
