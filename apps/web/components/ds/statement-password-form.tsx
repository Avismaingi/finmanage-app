'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Lock } from 'lucide-react';

import { cn } from '@/lib/utils';

// Statement sources you can save a PDF password for. `code` is the key the worker
// stores the password under (and the parser looks it up by). Bank statements are
// live; the credit-card ones are wired up as their parsers land.
const BANKS = [
  { code: 'sbi', name: 'SBI — savings e-statement' },
  { code: 'bob', name: 'Bank of Baroda — savings e-statement' },
  { code: 'hdfc', name: 'HDFC Bank — combined/savings statement' },
  { code: 'hdfc_cc', name: 'HDFC Regalia Gold — credit card' },
  { code: 'icici_cc', name: 'ICICI Amazon Pay — credit card' },
  { code: 'axis_cc', name: 'Axis Vistara — credit card' },
] as const;

// Codes whose parser is already live (so we can label the rest "parser coming").
const LIVE = new Set(['sbi', 'bob', 'hdfc', 'hdfc_cc', 'icici_cc', 'axis_cc']);

type State = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Enter/replace the e-statement PDF password for a bank. The password is sent to
 * the server route, which forwards it to the worker to be stored encrypted — it is
 * never held in the browser beyond this form's local state.
 */
export function StatementPasswordForm({ savedVendors }: { savedVendors: string[] }) {
  const router = useRouter();
  const [vendor, setVendor] = useState<string>(BANKS[0].code);
  const [password, setPassword] = useState('');
  const [state, setState] = useState<State>('idle');
  const [msg, setMsg] = useState('');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return;
    setState('saving');
    setMsg('');
    try {
      const res = await fetch('/api/statements/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendor, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState('error');
        setMsg(body.error ?? 'Could not save.');
        return;
      }
      setState('saved');
      setPassword('');
      setMsg('Saved — encrypted. Now run “Sync statements”.');
      router.refresh();
    } catch {
      setState('error');
      setMsg('Could not reach the service.');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {savedVendors.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {savedVendors.map((v) => (
            <span key={v} className="tag tag-sage inline-flex items-center gap-1">
              <Check size={12} strokeWidth={3} /> {v.toUpperCase()} password saved
            </span>
          ))}
        </div>
      )}

      <form onSubmit={save} className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            className="rounded-pill border border-divider bg-bg px-3 py-2 text-[13px] font-semibold"
            aria-label="Bank"
          >
            {BANKS.map((b) => (
              <option key={b.code} value={b.code}>
                {b.name}
              </option>
            ))}
          </select>
          <div className="relative flex-1">
            <Lock
              size={14}
              strokeWidth={2.5}
              className="text-muted pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Statement PDF password"
              autoComplete="off"
              className="w-full rounded-pill border border-divider bg-bg py-2 pl-8 pr-3 text-[13px]"
            />
          </div>
          <button
            type="submit"
            disabled={state === 'saving' || !password}
            className="btn btn-primary self-start"
          >
            {state === 'saving' ? 'Saving…' : 'Save'}
          </button>
        </div>
        {msg && (
          <span className={cn('text-[11.5px]', state === 'error' ? 'text-accent-700' : 'text-muted')}>
            {msg}
          </span>
        )}
        {!LIVE.has(vendor) && !msg && (
          <span className="text-muted text-[11.5px]">
            Saved encrypted right away; this statement type&apos;s importer is being enabled — it&apos;ll
            import automatically once live.
          </span>
        )}
      </form>
    </div>
  );
}
