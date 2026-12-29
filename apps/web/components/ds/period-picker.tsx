'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarRange } from 'lucide-react';

import { DEFAULT_WINDOW_DAYS } from '@/lib/spend';
import { cn } from '@/lib/utils';

/** Quick windows, in days back from today. `null` = everything on record. */
const PRESETS: Array<[label: string, days: number | null]> = [
  ['30d', 30],
  ['90d', 90],
  ['6m', 183],
  ['1y', 365],
  ['All', null],
];

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * Choose the window of activity to load.
 *
 * The window exists for a reason beyond taste: PostgREST caps a response at
 * `max_rows` (1000), and paging around that silently became "fetch and render
 * every transaction ever". Defaulting to a recent
 * window keeps the page fast, and the presets make widening it one click rather
 * than a hidden capability. "All" stays available; nothing is taken away.
 *
 * Drives the server component through query params, so filtering happens in the
 * database rather than being hidden client-side.
 */
export function PeriodPicker({
  month,
  from,
  to,
  all,
  basePath = '/spend',
  loaded,
}: {
  month?: string;
  from?: string;
  to?: string;
  /** '1' when the caller asked for the full history. */
  all?: string;
  /** Route the filter drives; Reports reuses this picker over its own data. */
  basePath?: '/spend' | '/report';
  /** How many rows the current window returned, shown so the cost is visible. */
  loaded?: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fromV, setFromV] = useState(from ?? '');
  const [toV, setToV] = useState(to ?? '');

  function go(params: Record<string, string>) {
    const q = new URLSearchParams(params).toString();
    router.push((q ? `${basePath}?${q}` : basePath) as Parameters<typeof router.push>[0]);
  }

  // Which preset, if any, the current URL corresponds to.
  const activePreset = (() => {
    if (all === '1') return 'All';
    if (month) return null;
    if (!from || !to) return `${DEFAULT_WINDOW_DAYS}d`;
    const preset = PRESETS.find(([, days]) => days !== null && from === isoDaysAgo(days));
    return preset?.[0] ?? null;
  })();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-[7px]">
        {PRESETS.map(([label, days]) => (
          <button
            key={label}
            onClick={() =>
              days === null ? go({ all: '1' }) : go({ from: isoDaysAgo(days), to: isoDaysAgo(0) })
            }
            aria-pressed={activePreset === label}
            className={cn('tag tag-lg', activePreset === label ? 'tag-solid' : 'tag-neutral')}
          >
            {label}
          </button>
        ))}

        <span aria-hidden className="mx-1 h-4 w-px bg-divider" />

        <input
          type="month"
          value={month ?? ''}
          onChange={(e) => (e.target.value ? go({ month: e.target.value }) : go({}))}
          className="rounded-pill border border-divider bg-bg px-3 py-1.5 text-[12.5px] font-semibold"
          aria-label="Jump to a month"
        />
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={cn('tag tag-lg', open ? 'tag-solid' : 'tag-neutral')}
        >
          <CalendarRange size={13} strokeWidth={2.5} aria-hidden /> Custom
        </button>

        {loaded !== undefined && (
          <span className="text-muted ml-auto text-[11.5px] font-semibold">
            {loaded.toLocaleString('en-IN')} loaded
          </span>
        )}
      </div>

      {open && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-muted flex flex-col text-[10.5px]">
            From
            <input
              type="date"
              value={fromV}
              onChange={(e) => setFromV(e.target.value)}
              className="rounded-pill border border-divider bg-bg px-3 py-1.5 text-[12.5px]"
            />
          </label>
          <label className="text-muted flex flex-col text-[10.5px]">
            To
            <input
              type="date"
              value={toV}
              onChange={(e) => setToV(e.target.value)}
              className="rounded-pill border border-divider bg-bg px-3 py-1.5 text-[12.5px]"
            />
          </label>
          <button
            disabled={!fromV || !toV}
            onClick={() => go({ from: fromV, to: toV })}
            className="btn btn-primary"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  );
}
