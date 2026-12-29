import { FileText, Link2, Mail, PiggyBank } from 'lucide-react';

import { ScreenHeader } from '@/components/ds/screen-header';
import { ManualAssetsForm, type ManualAsset } from '@/components/ds/manual-assets-form';
import { StatementPasswordForm } from '@/components/ds/statement-password-form';
import { SyncActionButton } from '@/components/ds/sync-action-button';
import { SyncButton } from '@/components/ds/sync-button';
import { DEMO_USER, isDemoMode } from '@/lib/demo/mode';
import { istShortY } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

/** Google consent URL — public client_id only; the secret lives in the worker.
 * Params + redirect must match the worker's GmailAuth and the Google console. */
function googleAuthUrl(): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: 'http://localhost:3000/api/google/callback',
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/gmail.readonly openid email',
    access_type: 'offline',
    prompt: 'consent',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
}

const STATUS_LABEL: Record<string, { text: string; tag: string }> = {
  connected: { text: 'Connected', tag: 'tag-sage' },
  stale: { text: 'Session expired', tag: 'tag-accent' },
  disconnected: { text: 'Disconnected', tag: 'tag-neutral' },
  error: { text: 'Error', tag: 'tag-accent' },
};

export default async function SettingsPage() {
  const demo = isDemoMode();
  const kiteLoginUrl = `https://kite.zerodha.com/connect/login?api_key=${process.env.KITE_API_KEY}&v=3`;

  if (demo) {
    return (
      <main className="md:mx-auto md:max-w-[640px]">
        <ScreenHeader kicker="Settings" title="Account" />

        <div className="card elev-sm mx-5 mt-4 flex-row items-center gap-3 md:mx-0">
          <div className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-sage-300 text-[13px] font-bold text-sage-900">
            {DEMO_USER.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-muted">Signed in as</div>
            <div className="truncate text-sm font-semibold">{DEMO_USER.email}</div>
          </div>
        </div>

        <div className="mx-5 mt-6 md:mx-0">
          <h3 className="mb-2 text-[17px]">Connected accounts</h3>
          <div className="panel">
            <div className="grid h-11 w-11 place-items-center rounded-pill bg-accent-200 text-accent-800">
              <Link2 size={20} strokeWidth={2.75} />
            </div>
            <p className="mt-1 text-sm font-semibold">No accounts linked in demo mode</p>
            <p className="text-muted text-[12.5px]">
              Everything on this screen is mock data. Set the Supabase env vars and sign in for
              real to link Zerodha and see your own accounts here.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: accountsRaw } = await supabase
    .from('accounts')
    .select('id, vendor, display_name, status, last_synced_at')
    .order('created_at');
  const accounts =
    (accountsRaw as Array<{
      id: string;
      vendor: string;
      display_name: string;
      status: string;
      last_synced_at: string | null;
    }>) ?? [];

  const userTag = (user?.email?.split('@')[0] ?? 'you').slice(0, 2).toUpperCase();
  const brokerAccounts = accounts.filter((a) => a.vendor !== 'google');
  const emailAccount = accounts.find((a) => a.vendor === 'google') ?? null;

  // Banks the user has already saved an e-statement password for (RLS scopes to them).
  const { data: secretRows } = await supabase.from('statement_secrets').select('vendor');
  const savedVendors = ((secretRows as Array<{ vendor: string }>) ?? []).map((r) => r.vendor);

  // Hand-entered assets (PPF/FD/gold) that feed net worth.
  const { data: assetRows } = await supabase
    .from('manual_assets')
    .select('id, label, kind, amount, as_of_date')
    .order('amount', { ascending: false });
  const manualAssets = (assetRows as ManualAsset[] | null) ?? [];

  return (
    <main className="md:mx-auto md:max-w-[640px]">
      <ScreenHeader kicker="Settings" title="Account" />

      <div className="card elev-sm mx-5 mt-4 flex-row items-center gap-3 md:mx-0">
        <div className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-sage-300 text-[13px] font-bold text-sage-900">
          {userTag}
        </div>
        <div className="min-w-0">
          <div className="text-[11px] text-muted">Signed in as</div>
          <div className="truncate text-sm font-semibold">{user?.email}</div>
        </div>
      </div>

      <div className="mx-5 mt-6 md:mx-0">
        <h3 className="mb-2 text-[17px]">Connected accounts</h3>

        {brokerAccounts.length === 0 ? (
          <div className="panel">
            <div className="grid h-11 w-11 place-items-center rounded-pill bg-accent-200 text-accent-800">
              <Link2 size={20} strokeWidth={2.75} />
            </div>
            <p className="mt-1 text-sm font-semibold">No broker linked yet</p>
            <p className="text-muted text-[12.5px]">
              Link Zerodha to see your holdings, SIPs and cash balance across the app.
            </p>
            <a href={kiteLoginUrl} className="btn btn-primary mt-2 self-start">
              Connect Zerodha
            </a>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {brokerAccounts.map((a) => {
              const s = STATUS_LABEL[a.status] ?? STATUS_LABEL.disconnected;
              return (
                <div key={a.id} className="panel">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold">{a.display_name}</div>
                      <div className="text-muted text-[11px] capitalize">{a.vendor}</div>
                    </div>
                    <span className={`tag ${s.tag}`}>{s.text}</span>
                  </div>
                  <div className="text-muted mt-1 text-[11px]">
                    {a.last_synced_at
                      ? `Last synced ${istShortY(a.last_synced_at)}`
                      : 'Never synced'}
                  </div>
                  <div className="mt-3">
                    <SyncButton kiteLoginUrl={kiteLoginUrl} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mx-5 mt-6 md:mx-0">
        <h3 className="mb-2 text-[17px]">Email for spend</h3>
        <div className="panel">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-accent-200 text-accent-800">
                <Mail size={20} strokeWidth={2.75} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">
                  {emailAccount ? emailAccount.display_name : 'Gmail'}
                </div>
                <div className="text-muted text-[11px]">
                  {emailAccount ? 'Read-only, for card & bank alerts' : 'Not connected'}
                </div>
              </div>
            </div>
            {emailAccount && (
              <span
                className={`tag ${(STATUS_LABEL[emailAccount.status] ?? STATUS_LABEL.disconnected).tag}`}
              >
                {(STATUS_LABEL[emailAccount.status] ?? STATUS_LABEL.disconnected).text}
              </span>
            )}
          </div>
          <p className="text-muted mt-1 text-[12px]">
            FinManage reads only your bank/card transaction alerts (gmail.readonly) to track
            spend. It never sends email or stores message bodies.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a href={googleAuthUrl()} className="btn btn-secondary self-start">
              {emailAccount ? 'Reconnect email' : 'Connect email'}
            </a>
            {emailAccount && (
              <SyncActionButton endpoint="/api/spend/sync" label="Sync spend now" kind="email" />
            )}
          </div>
        </div>
      </div>

      <div className="mx-5 mt-6 md:mx-0">
        <h3 className="mb-2 text-[17px]">Other investments</h3>
          <div className="panel">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-sage-200 text-sage-900">
              <PiggyBank size={20} strokeWidth={2.75} />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">PPF, FDs, gold</div>
              <div className="text-muted text-[11px]">
                Nothing can sync these, so net worth counted them as zero
              </div>
            </div>
          </div>
          <p className="text-muted mt-1 text-[12px]">
            Add them by hand and they join net worth. Each keeps its own as-of date — a typed
            balance goes stale quietly, so the age is shown rather than assumed away.
          </p>
          <div className="mt-3">
            <ManualAssetsForm assets={manualAssets} />
          </div>
        </div>
      </div>

      {emailAccount && (
        <div className="mx-5 mt-6 md:mx-0">
          <h3 className="mb-2 text-[17px]">Bank statements</h3>
          <div className="panel">
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-accent-200 text-accent-800">
                <FileText size={20} strokeWidth={2.75} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">Monthly e-statement PDFs</div>
                <div className="text-muted text-[11px]">
                  For banks that email statements, not per-transaction alerts (e.g. Bank of Baroda,
                  SBI)
                </div>
              </div>
            </div>
            <p className="text-muted mt-1 text-[12px]">
              Statement PDFs are password-protected. Save the password once (stored encrypted) and
              FinManage decrypts and imports each month&apos;s transactions.
            </p>
            <div className="mt-3">
              <StatementPasswordForm savedVendors={savedVendors} />
            </div>
            <div className="mt-3 border-t border-divider pt-3">
              <SyncActionButton
                endpoint="/api/statements/sync"
                label="Sync statements"
                kind="statements"
              />
            </div>
          </div>
        </div>
      )}

      <p className="text-muted mx-6 mt-6 text-[12.5px] md:mx-0">
        Podcast feed and job health arrive in Phase 5.
      </p>
    </main>
  );
}
