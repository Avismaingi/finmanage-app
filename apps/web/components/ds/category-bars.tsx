import Link from 'next/link';
import type { Route } from 'next';

import { inrWhole } from '@/lib/format';
import type { CategorySlice } from '@/lib/spend';

/**
 * Spend by category — a ranked horizontal bar list.
 *
 * Horizontal because the category names are long, and ranked because the reader's
 * job is "what did I spend most on". Every bar takes the *same* hue: these
 * categories are nominal (reordering them changes nothing), so colouring each one
 * differently would spend the identity channel re-encoding what bar length already
 * shows — and the two hues this design system has, terracotta and sage, fail
 * colour-blind separation as adjacent series anyway (ΔE 4.8 under protanopia).
 * Identity comes from the label beside each bar.
 *
 * Rendered as a real <table> so the numbers are reachable without seeing the bars.
 */
export function CategoryBars({
  slices,
  periodQuery,
}: {
  slices: CategorySlice[];
  /** Carried onto the Activity links so a drill-down keeps the same period. */
  periodQuery?: string;
}) {
  if (slices.length === 0) {
    return (
      <p className="text-muted px-1 py-6 text-center text-[12.5px]">
        No spend in this period.
      </p>
    );
  }
  const max = slices[0].total;

  return (
    <table className="w-full border-collapse text-left">
      <caption className="sr-only">Spend by category, largest first</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Amount</th>
          <th scope="col">Share</th>
          <th scope="col">Transactions</th>
        </tr>
      </thead>
      <tbody>
        {slices.map((s) => (
          <tr key={s.name} className="group">
            <th scope="row" className="w-full py-[7px] pr-3 font-normal align-top">
              <Link
                href={
                  `/spend?category=${encodeURIComponent(s.name)}${
                    periodQuery ? `&${periodQuery.slice(1)}` : ''
                  }` as Route
                }
                className="block rounded-[10px] px-1 py-1 no-underline transition-colors hover:bg-neutral-200"
                title={`${s.name} · ${inrWhole(s.total)} · ${s.count} transactions`}
              >
                <span className="flex items-baseline justify-between gap-3 text-[13px] font-semibold text-text">
                  <span className="truncate">{s.name}</span>
                  <span className="flex-none tabular-nums">{inrWhole(s.total)}</span>
                </span>
                {/* Thin mark, 4px rounded data-end, anchored to the baseline. */}
                <span
                  aria-hidden
                  className="mt-1.5 block h-[9px] w-full overflow-hidden rounded-[4px] bg-neutral-200"
                >
                  <span
                    className="block h-full rounded-[4px] bg-accent"
                    style={{ width: `${Math.max((s.total / max) * 100, 1.5)}%` }}
                  />
                </span>
                <span className="text-muted mt-1 block text-[11px] font-semibold">
                  {(s.share * 100).toFixed(s.share < 0.1 ? 1 : 0)}% · {s.count} txn
                  {s.count === 1 ? '' : 's'}
                </span>
              </Link>
            </th>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
