'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

import { cn } from '@/lib/utils';

type State = 'idle' | 'syncing' | 'done' | 'reconnect' | 'error';

export function SyncButton({ kiteLoginUrl }: { kiteLoginUrl: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>('idle');
  const [msg, setMsg] = useState('');

  async function sync() {
    setState('syncing');
    setMsg('');
    try {
      const res = await fetch('/api/sync', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setState('done');
        setMsg(`Synced ${body.holdings_count ?? 0} holdings, ${body.sips_count ?? 0} SIPs.`);
        router.refresh(); // pull the fresh numbers into the server components
        return;
      }
      if (body.needsReconnect) {
        setState('reconnect');
        setMsg('Your Zerodha session expired.');
        return;
      }
      setState('error');
      setMsg(body.error ?? 'Sync failed.');
    } catch {
      setState('error');
      setMsg('Could not reach the sync service.');
    }
  }

  if (state === 'reconnect') {
    return (
      <div className="flex flex-col gap-2">
        <a href={kiteLoginUrl} className="btn btn-primary">
          Reconnect Zerodha
        </a>
        <span className="text-[11.5px] text-accent-700">{msg}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button onClick={sync} disabled={state === 'syncing'} className="btn btn-secondary">
        <RefreshCw size={15} strokeWidth={2.5} className={cn(state === 'syncing' && 'animate-spin')} />
        {state === 'syncing' ? 'Syncing…' : 'Sync now'}
      </button>
      {msg && (
        <span
          className={cn(
            'text-[11.5px]',
            state === 'error' ? 'text-accent-700' : 'text-muted',
          )}
        >
          {msg}
        </span>
      )}
    </div>
  );
}
