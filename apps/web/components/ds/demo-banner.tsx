import { Sparkles } from 'lucide-react';

/** Shown only in demo mode (lib/demo/mode.ts) — mock data, no Supabase/worker. */
export function DemoBanner() {
  return (
    <div className="flex items-center gap-2 bg-accent-800 px-4 py-2 text-[11px] font-semibold text-bg">
      <Sparkles size={13} strokeWidth={2.75} />
      Demo data — no account is connected yet
    </div>
  );
}
