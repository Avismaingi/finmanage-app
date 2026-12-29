import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';

import { NewsList, NewsMore, type NewsListItem } from '@/components/ds/news-list';
import { Sparkline } from '@/components/ds/sparkline';
import { StatPill } from '@/components/ds/stat-pill';
import { isDemoMode } from '@/lib/demo/mode';
import { direction, inrWhole, istShortY, pct, signedInr } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export default async function InstrumentDetailPage({
  params,
}: {
  params: Promise<{ instrumentId: string }>;
}) {
  const { instrumentId } = await params;

  // Demo mode has no per-instrument route; send them back to the list.
  if (isDemoMode()) notFound();

  const supabase = await createClient();

  const { data: instrRaw } = await supabase
    .from('instruments')
    .select('id, symbol, name, kind, exchange, isin')
    .eq('id', instrumentId)
    .maybeSingle();
  const instrument = instrRaw as {
    id: string;
    symbol: string;
    name: string;
    kind: string;
    exchange: string | null;
    isin: string | null;
  } | null;
  if (!instrument) notFound();

  // Latest snapshot = current position economics.
  const { data: latestRaw } = await supabase
    .from('holdings_snapshots')
    .select('as_of_date, qty, avg_price, ltp, market_value, unrealised_pnl, day_change')
    .eq('instrument_id', instrumentId)
    .order('as_of_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  const pos = latestRaw as {
    as_of_date: string;
    qty: number;
    avg_price: number;
    ltp: number | null;
    market_value: number | null;
    unrealised_pnl: number | null;
    day_change: number | null;
  } | null;
  if (!pos) notFound();

  // Our own snapshot history for this instrument — honest "since you connected"
  // value trend, no external price source. Grows over time.
  const { data: histRaw } = await supabase
    .from('holdings_snapshots')
    .select('as_of_date, market_value')
    .eq('instrument_id', instrumentId)
    .order('as_of_date', { ascending: true });
  const history = (histRaw as Array<{ as_of_date: string; market_value: number | null }>) ?? [];
  const trend = history.map((h) => Number(h.market_value ?? 0)).filter((v) => v > 0);

  // Portfolio weight — this holding as a share of the whole book on the same day.
  const { data: totalRow } = await supabase
    .from('holdings_snapshots')
    .select('market_value')
    .eq('as_of_date', pos.as_of_date);
  const portfolioTotal = ((totalRow as Array<{ market_value: number | null }>) ?? []).reduce(
    (sum, r) => sum + Number(r.market_value ?? 0),
    0,
  );
  const weightPct =
    portfolioTotal > 0 && pos.market_value !== null
      ? (Number(pos.market_value) / portfolioTotal) * 100
      : null;

  const isMf = instrument.kind === 'mf';
  const cost = Number(pos.avg_price) * Number(pos.qty);
  const pnl = pos.unrealised_pnl === null ? null : Number(pos.unrealised_pnl);
  const returnPct = pnl !== null && cost > 0 ? pnl / cost : 0;
  const qtyLabel = Number(pos.qty).toLocaleString('en-IN', { maximumFractionDigits: 3 });

  // News matched to this holding specifically. `news_matches` carries the reason,
  // so the list can say why each item is here rather than asserting relevance.
  const { data: newsRaw } = await supabase
    .from('news_matches')
    .select('kind, reason, news_items(id, source, url, title, published_at)')
    .eq('instrument_id', instrumentId)
    .limit(30);
  const news: NewsListItem[] = (
    (newsRaw as unknown as Array<{
      kind: 'name' | 'theme';
      reason: string;
      news_items: {
        id: string;
        source: string;
        url: string;
        title: string;
        published_at: string;
      } | null;
    }>) ?? []
  )
    .filter((r) => r.news_items !== null)
    .map((r) => ({ ...r.news_items!, reason: r.reason, kind: r.kind }))
    .sort((a, b) => (a.published_at < b.published_at ? 1 : -1))
    .slice(0, 6);

  return (
    <main className="md:mx-auto md:max-w-[760px]">
      <div className="px-6 pt-4 md:px-0">
        <Link
          href="/dashboard"
          className="text-muted mb-2 inline-flex items-center gap-1 text-[12px] font-semibold"
        >
          <ChevronLeft size={15} strokeWidth={2.5} /> Portfolio
        </Link>
        <p className="kicker">{isMf ? 'Mutual fund' : (instrument.exchange ?? 'Holding')}</p>
        <h1 className="mt-0.5 text-[24px] md:text-[28px]">
          {isMf ? instrument.name : instrument.symbol}
        </h1>
        {!isMf && instrument.name !== instrument.symbol && (
          <p className="text-muted text-[12.5px]">{instrument.name}</p>
        )}
      </div>

      <section className="mx-5 mt-4 rounded-[32px] bg-surface px-6 pb-5 pt-6 md:mx-0 md:px-8">
        <div className="text-[12.5px] text-muted">Current value</div>
        <div className="mt-1 font-heading text-[40px] leading-none tracking-tight md:text-[52px]">
          {pos.market_value !== null ? inrWhole(Number(pos.market_value)) : '—'}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-[7px]">
          {pos.day_change !== null && (
            <span className={`tag ${direction(Number(pos.day_change)) === 'gain' ? 'tag-sage' : 'tag-accent'}`}>
              {signedInr(Number(pos.day_change))} today
            </span>
          )}
          {pnl !== null && (
            <span className={`tag ${direction(pnl) === 'gain' ? 'tag-sage' : 'tag-accent'}`}>
              {signedInr(pnl)} · {pct(returnPct)}
            </span>
          )}
          <span className="text-muted text-[11.5px]">as of {istShortY(pos.as_of_date)}</span>
        </div>
        {trend.length >= 2 && (
          <div className="mt-5">
            <Sparkline
              points={trend}
              stroke={direction(pnl ?? 0) === 'gain' ? 'var(--color-accent-2)' : 'var(--color-accent)'}
            />
            <p className="text-muted mt-1 text-[10.5px]">
              Value since connected — a full price history chart is deferred (see roadmap Phase 2b).
            </p>
          </div>
        )}
      </section>

      <div className="mt-4 grid grid-cols-2 gap-[10px] px-5 md:mx-0 md:grid-cols-4 md:px-0">
        <StatPill label={isMf ? 'Units' : 'Quantity'} value={qtyLabel} />
        <StatPill label="Avg cost" value={`₹${Number(pos.avg_price).toFixed(2)}`} />
        <StatPill
          label="Last price"
          value={pos.ltp !== null ? `₹${Number(pos.ltp).toFixed(2)}` : '—'}
        />
        <StatPill label="Invested" value={inrWhole(cost)} />
        <StatPill label="Return" value={pct(returnPct)} tone={direction(pnl ?? 0)} />
        {weightPct !== null && (
          <StatPill
            label="Portfolio weight"
            value={`${weightPct.toFixed(1)}%`}
            fill={weightPct >= 20 ? 'sage' : 'card'}
          />
        )}
      </div>

      {news.length > 0 && (
        <section className="panel mx-5 mt-5 md:mx-0">
          <div className="flex items-baseline justify-between gap-3">
            <h4 className="text-[15px]">In the news</h4>
            <NewsMore />
          </div>
          <div className="mt-2">
            <NewsList items={news} />
          </div>
        </section>
      )}

      {instrument.isin && (
        <p className="text-muted mx-6 mt-4 text-[11px] md:mx-0">ISIN {instrument.isin}</p>
      )}
    </main>
  );
}
