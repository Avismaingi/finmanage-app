-- Phase 3: the Gmail connection is modelled as an account (kind='email',
-- vendor='google', external_id=the gmail address) so it reuses the whole
-- credentials/encryption/status machinery the broker flow already has — the
-- encrypted OAuth refresh token lives in `credentials` exactly like a Kite token.
alter type account_kind add value if not exists 'email';
