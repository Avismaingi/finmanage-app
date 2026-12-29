import { inrCompact, inrWhole } from '@/lib/format';
import type { MonthPoint } from '@/lib/spend';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function label(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

/**
 * Spend per month — one series, so one hue and no legend; the heading names it.
 *
 * Empty months are drawn as an empty track rather than skipped. A gap between two
 * busy months is a signal that ingestion missed that month, and it is only
 * readable if the month still occupies its slot on the axis.
 */
export function MonthColumns({ points }: { points: MonthPoint[] }) {
  if (points.length === 0) return null;
  const max = Math.max(...points.map((p) => p.total), 1);

  return (
    <figure className="m-0">
      <div className="flex items-end gap-[2px]" style={{ height: 132 }}>
        {points.map((p) => {
          const pct = (p.total / max) * 100;
          return (
            <div key={p.month} className="flex h-full flex-1 flex-col justify-end">
              <div
                className="relative flex h-full items-end rounded-[4px] bg-neutral-200/60"
                title={
                  p.count === 0
                    ? `${label(p.month)} · no data`
                    : `${label(p.month)} · ${inrWhole(p.total)} · ${p.count} txns`
                }
              >
                <div
                  className={p.total > 0 ? 'w-full rounded-[4px] bg-accent' : 'w-full'}
                  style={{ height: `${Math.max(pct, p.total > 0 ? 2 : 0)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[2px]">
        {points.map((p, i) => (
          <div
            key={p.month}
            className="text-muted flex-1 text-center text-[9.5px] font-semibold"
            // Every label would collide on a 14-month series; show every other one.
            aria-hidden={i % 2 === 1 || undefined}
          >
            {i % 2 === 0 ? label(p.month) : ' '}
          </div>
        ))}
      </div>
      <figcaption className="text-muted mt-2 text-[11px]">
        Peak {inrCompact(max)} · an empty column is a month with no recorded spend, which usually
        means a statement never arrived rather than a quiet month.
      </figcaption>
    </figure>
  );
}
