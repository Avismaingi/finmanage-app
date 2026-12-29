import Link from 'next/link';
import type { Route } from 'next';

import { inrWhole } from '@/lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const short = (month: string) => MONTHS[Number(month.split('-')[1]) - 1];

export interface AccountCoverage {
  name: string;
  /** YYYY-MM → transactions recorded that month. */
  months: Record<string, number>;
  /** The account's own first month of data; earlier gaps are "not open yet", not losses. */
  firstMonth: string | null;
}

export interface HealthSignal {
  label: string;
  detail: string;
  count: number;
  amount?: number;
  href?: string;
  tone: 'ok' | 'attention';
}

/**
 * Whether the numbers elsewhere in the app can be trusted, shown rather than assumed.
 *
 * The coverage grid is a heatmap — a magnitude across a grid, so one hue, darker
 * for busier. A month with **no** rows gets its own hollow treatment rather than
 * the lightest step: an absence is a different kind of fact from a small number,
 * and it is the one this grid exists to expose. Months before an account's first
 * transaction are left blank, since they are not gaps.
 */
export function DataHealth({
  months,
  coverage,
  signals,
}: {
  months: string[];
  coverage: AccountCoverage[];
  signals: HealthSignal[];
}) {
  // Sequential steps, light → dark, from one hue.
  const STEPS = ['bg-accent-200', 'bg-accent-300', 'bg-accent-400', 'bg-accent-500', 'bg-accent-600'];
  const busiest = Math.max(
    1,
    ...coverage.flatMap((a) => Object.values(a.months)),
  );
  const step = (n: number) =>
    STEPS[Math.min(STEPS.length - 1, Math.floor((n / busiest) * STEPS.length))];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-[10px]">
        {signals.map((s) => (
          <div
            key={s.label}
            className={`flex-1 rounded-[20px] px-4 py-3 ${
              s.tone === 'attention' ? 'bg-accent-200' : 'border border-divider bg-card'
            }`}
            style={{ minWidth: 170 }}
          >
            <div className={`kicker ${s.tone === 'attention' ? 'kicker-accent' : ''}`}>
              {s.label}
            </div>
            <div className="mt-1 font-heading text-[21px] leading-none tabular-nums">
              {s.count}
              {s.amount !== undefined && s.amount > 0 && (
                <span className="ml-2 text-[12px] font-semibold">{inrWhole(s.amount)}</span>
              )}
            </div>
            <p className="text-muted mt-1 text-[11px] font-semibold leading-[1.45]">{s.detail}</p>
            {s.href && s.count > 0 && (
              <Link href={s.href as Route} className="mt-1.5 inline-block text-[11.5px] font-bold text-accent-700">
                Review →
              </Link>
            )}
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-left">
          <caption className="text-muted mb-2 text-left text-[11.5px]">
            Transactions recorded per account per month. A hollow cell is a month with none —
            between two filled months that means data is missing, not that nothing happened.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="text-muted pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em]">
                Account
              </th>
              {months.map((m) => (
                <th
                  key={m}
                  scope="col"
                  className="text-muted pb-1.5 text-center text-[9.5px] font-semibold"
                >
                  {short(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {coverage.map((a) => (
              <tr key={a.name}>
                <th scope="row" className="max-w-[150px] truncate py-[3px] pr-3 text-[12px] font-semibold">
                  {a.name}
                </th>
                {months.map((m) => {
                  const n = a.months[m] ?? 0;
                  const beforeOpening = a.firstMonth !== null && m < a.firstMonth;
                  return (
                    <td key={m} className="px-[2px] py-[3px]">
                      <div
                        title={
                          beforeOpening
                            ? `${a.name} · ${short(m)} · before this account's first transaction`
                            : `${a.name} · ${short(m)} · ${n} transaction${n === 1 ? '' : 's'}`
                        }
                        className={`h-[22px] rounded-[5px] ${
                          beforeOpening
                            ? ''
                            : n === 0
                              ? 'border border-dashed border-accent-400'
                              : step(n)
                        }`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
