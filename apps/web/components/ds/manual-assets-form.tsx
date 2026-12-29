'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';

import { inrWhole, istShortY, stalenessLabel } from '@/lib/format';

export interface ManualAsset {
  id: string;
  label: string;
  kind: string;
  amount: number;
  as_of_date: string;
}

const KINDS = [
  ['ppf', 'PPF'],
  ['epf', 'EPF'],
  ['fd', 'Fixed deposit'],
  ['gold', 'Gold'],
  ['property', 'Property'],
  ['other', 'Other'],
] as const;

/**
 * Assets nothing can sync for us — PPF, FDs, gold — typed by hand so they stop
 * being valued at zero in net worth.
 *
 * Each row keeps its own as-of date and says how old it is. A hand-typed balance
 * goes stale silently, and a stale figure presented as current is exactly the
 * failure this app has been fixing elsewhere; better to show the age than to
 * imply freshness we cannot back up.
 */
export function ManualAssetsForm({ assets }: { assets: ManualAsset[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(assets.length === 0);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<string>('ppf');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/manual-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const { error: message } = (await res.json().catch(() => ({}))) as { error?: string };
        setError(message ?? 'Could not save.');
        return;
      }
      setLabel('');
      setAmount('');
      setAdding(false);
      router.refresh();
    } catch {
      setError('Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const total = assets.reduce((s, a) => s + Number(a.amount), 0);

  return (
    <div className="flex flex-col gap-3">
      {assets.length > 0 && (
        <div className="flex flex-col gap-1">
          {assets.map((a) => {
            const stale = stalenessLabel(a.as_of_date, new Date(), 120);
            return (
              <div key={a.id} className="rule flex items-center gap-3 py-2 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold">{a.label}</div>
                  <div className="text-muted text-[11px]">
                    {KINDS.find(([k]) => k === a.kind)?.[1] ?? a.kind} · as of{' '}
                    {istShortY(a.as_of_date)}
                    {stale && <span className="ml-1 text-accent-700">· {stale}</span>}
                  </div>
                </div>
                <div className="text-[14px] font-semibold tabular-nums">
                  {inrWhole(Number(a.amount))}
                </div>
                <button
                  onClick={() => send({ id: a.id, delete: true })}
                  disabled={busy}
                  aria-label={`Remove ${a.label}`}
                  className="text-muted hover:text-accent-700"
                >
                  <Trash2 size={15} strokeWidth={2.5} />
                </button>
              </div>
            );
          })}
          <div className="flex justify-between pt-2 text-[12.5px] font-semibold">
            <span className="text-muted">Counted in net worth</span>
            <span className="tabular-nums">{inrWhole(total)}</span>
          </div>
        </div>
      )}

      {adding ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="field">
            Label
            <input
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="PPF — SBI"
            />
          </label>
          <label className="field">
            Kind
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Balance
            <input
              className="input"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="250000"
            />
          </label>
          <button
            className="btn btn-primary"
            disabled={busy || !label.trim() || !amount.trim()}
            onClick={() => send({ label, kind, amount })}
          >
            {busy ? 'Saving…' : 'Add'}
          </button>
          {assets.length > 0 && (
            <button className="btn btn-secondary" onClick={() => setAdding(false)}>
              Cancel
            </button>
          )}
        </div>
      ) : (
        <button className="btn btn-secondary self-start" onClick={() => setAdding(true)}>
          <Plus size={15} strokeWidth={2.75} /> Add an asset
        </button>
      )}

      {error && <p className="text-[12px] font-semibold text-accent-700">{error}</p>}
    </div>
  );
}
