import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

import type { RealHolding } from '@/lib/portfolio';
import { direction, inrCompact, inrWhole, pct, signedInr } from '@/lib/format';
import { cn } from '@/lib/utils';

const TINT_CLASSES = [
  'bg-accent-200 text-accent-800',
  'bg-sage-200 text-sage-900',
  'bg-neutral-300 text-neutral-900',
] as const;

function tintFor(seed: string): (typeof TINT_CLASSES)[number] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return TINT_CLASSES[hash % TINT_CLASSES.length];
}

/** One holding, styled like every other row in the app (see TransactionRow) —
 * an avatar-led row rather than a spreadsheet column, so it reads the same way
 * on a phone as it does on desktop with no horizontal scroll. */
/** Mutual-fund "symbols" are ISINs (INF966L01689) — useless as a label, so the
 * fund name leads and units become the secondary line. Equity keeps its ticker. */
function labelsFor(holding: RealHolding): { primary: string; secondary: string } {
  const qty = holding.qty.toLocaleString('en-IN', { maximumFractionDigits: 3 });
  if (holding.kind === 'mf') {
    return {
      primary: holding.name,
      secondary: `${qty} units · avg ₹${holding.avgPrice.toFixed(2)}`,
    };
  }
  return {
    primary: holding.symbol,
    secondary: `${qty} qty · avg ${inrWhole(holding.avgPrice)}`,
  };
}

export function HoldingRow({ holding }: { holding: RealHolding }) {
  const pnl = holding.unrealisedPnl ?? 0;
  const costBasis = holding.avgPrice * holding.qty;
  const pnlPct = costBasis > 0 ? pnl / costBasis : 0;
  const dir = direction(pnl);
  const { primary, secondary } = labelsFor(holding);

  return (
    <Link
      href={`/portfolio/${holding.instrumentId}`}
      className="group flex items-center gap-[13px] rounded-[24px] px-3 py-[11px] transition-colors hover:bg-neutral-200"
    >
      <div
        className={cn(
          'grid h-[38px] w-[38px] flex-none place-items-center rounded-pill text-[12px] font-bold',
          tintFor(holding.symbol),
        )}
      >
        {primary.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '—'}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{primary}</div>
        <div className="text-muted truncate text-[11.5px]">{secondary}</div>
      </div>
      <div className="flex-none text-right">
        <div className="text-[14.5px] font-semibold">
          {holding.marketValue !== null ? inrCompact(holding.marketValue) : '—'}
        </div>
        <div
          className={cn(
            'text-[11px] font-semibold',
            dir === 'gain' ? 'text-sage-700' : 'text-accent-700',
          )}
        >
          {holding.unrealisedPnl !== null ? `${signedInr(pnl)} · ${pct(pnlPct)}` : '—'}
        </div>
      </div>
      {/* Drill-in affordance: a chevron that's faint at rest and firms up on
          hover, so the row reads as tappable without adding visual noise. */}
      <ChevronRight
        size={16}
        strokeWidth={2.5}
        className="text-muted -ml-1 flex-none opacity-30 transition-opacity group-hover:opacity-70"
      />
    </Link>
  );
}
