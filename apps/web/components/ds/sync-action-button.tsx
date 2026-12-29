'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

import { cn } from '@/lib/utils';

type State = 'idle' | 'syncing' | 'done' | 'error';

type Body = {
  error?: string;
  parsed_txns?: number;
  statements_parsed?: number;
  needs_password?: string[];
};

/** Posts to a spend/statement ingest endpoint and reports what came back. */
export function SyncActionButton({
  endpoint,
  label,
  kind,
}: {
  endpoint: string;
  label: string;
  kind: 'email' | 'statements';
}) {
  const router = useRouter();
  const [state, setState] = useState<State>('idle');
  const [msg, setMsg] = useState('');

  async function run() {
    setState('syncing');
    setMsg('');
    try {
      const res = await fetch(endpoint, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as Body;
      if (!res.ok) {
        setState('error');
        setMsg(body.error ?? 'Sync failed.');
        return;
      }
      setState('done');
      const n = body.parsed_txns ?? 0;
      if (kind === 'statements') {
        const missing = body.needs_password ?? [];
        setMsg(
          missing.length > 0
            ? `Parsed ${n}. Set a password for: ${missing.map((v) => v.toUpperCase()).join(', ')}.`
            : `Parsed ${n} transaction${n === 1 ? '' : 's'} from statements.`,
        );
      } else {
        setMsg(`Found ${n} transaction${n === 1 ? '' : 's'} in your alerts.`);
      }
      router.refresh();
    } catch {
      setState('error');
      setMsg('Could not reach the sync service.');
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button onClick={run} disabled={state === 'syncing'} className="btn btn-secondary self-start">
        <RefreshCw size={15} strokeWidth={2.5} className={cn(state === 'syncing' && 'animate-spin')} />
        {state === 'syncing' ? 'Syncing…' : label}
      </button>
      {msg && (
        <span className={cn('text-[11.5px]', state === 'error' ? 'text-accent-700' : 'text-muted')}>
          {msg}
        </span>
      )}
    </div>
  );
}
