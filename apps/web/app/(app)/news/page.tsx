import Link from 'next/link';
import { Newspaper } from 'lucide-react';

import { EmptyState } from '@/components/ds/empty-state';
import { ScreenHeader } from '@/components/ds/screen-header';
import { isDemoMode } from '@/lib/demo/mode';
import { relativeTxnTime } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

interface NewsRow {
  id: string;
  source: string;
  url: string;
  title: string;
  summary: string | null;
  published_at: string;
  topics: string[];
}

interface MatchRow {
  news_item_id: string;
  kind: 'name' | 'theme';
  reason: string;
  instruments: { symbol: string; name: string | null } | null;
}

/** "us_tech" → "US tech" — theme tags are snake_case internally. */
function prettyTopic(tag: string): string {
  const words = tag.replace(/_/g, ' ');
  return words === 'us tech' || words === 'us equity'
    ? words.replace('us', 'US')
    : words.charAt(0).toUpperCase() + words.slice(1);
}

export default async function NewsPage({
  searchParams,
}: {
  searchParams: Promise<{ mine?: string }>;
}) {
  if (isDemoMode()) {
    return (
      <main className="md:mx-auto md:max-w-[760px]">
        <ScreenHeader kicker="News" title="Market news" />
        <div className="panel mx-5 mt-4 md:mx-0">
          <p className="text-muted text-[12.5px]">
            Market headlines, matched to what you hold. Sign in for real to see your own.
          </p>
        </div>
      </main>
    );
  }

  const sp = await searchParams;
  const onlyMine = sp.mine !== '0';
  const supabase = await createClient();

  // Matches first: they decide which items qualify for the "mine" view, and they
  // carry the evidence shown under each headline.
  const { data: matchRaw } = await supabase
    .from('news_matches')
    .select('news_item_id, kind, reason, instruments(symbol, name)')
    .limit(1000);
  const matches = (matchRaw as unknown as MatchRow[]) ?? [];
  const byItem = new Map<string, MatchRow[]>();
  for (const m of matches) {
    byItem.set(m.news_item_id, [...(byItem.get(m.news_item_id) ?? []), m]);
  }

  let query = supabase
    .from('news_items')
    .select('id, source, url, title, summary, published_at, topics')
    .order('published_at', { ascending: false })
    .limit(120);
  if (onlyMine) {
    const ids = [...byItem.keys()];
    // No matches at all would make `.in()` an empty set, which returns nothing —
    // correct, and the empty state below explains it rather than looking broken.
    query = query.in('id', ids.length > 0 ? ids : ['00000000-0000-0000-0000-000000000000']);
  }
  const { data: newsRaw } = await query;
  const items = (newsRaw as NewsRow[] | null) ?? [];

  return (
    <main className="md:mx-auto md:max-w-[820px]">
      <ScreenHeader kicker="News" title="Market news" />

      <div className="flex flex-wrap items-center gap-[7px] px-6 pt-3 md:px-0">
        <Link href="/news" className={`tag tag-lg ${onlyMine ? 'tag-solid' : 'tag-neutral'}`}>
          Only my holdings
        </Link>
        <Link
          href={{ pathname: '/news', query: { mine: '0' } }}
          className={`tag tag-lg ${onlyMine ? 'tag-neutral' : 'tag-solid'}`}
        >
          Everything
        </Link>
        <span className="text-muted ml-auto text-[11.5px] font-semibold">
          {items.length} {items.length === 1 ? 'story' : 'stories'}
        </span>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={Newspaper}
          title={onlyMine ? 'Nothing about your holdings yet' : 'No news yet'}
          body={
            onlyMine
              ? 'Headlines are matched to your holdings by company name, and to your funds by asset class. Nothing in the latest pull mentioned either — switch to Everything to see the rest.'
              : 'Run a news sync and the market feeds will land here.'
          }
        />
      ) : (
        <div className="mx-5 mt-3 flex flex-col gap-2 md:mx-0">
          {items.map((item) => {
            const why = byItem.get(item.id) ?? [];
            return (
              <article key={item.id} className="panel gap-1.5">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[14.5px] font-semibold leading-[1.4] text-text no-underline hover:text-accent-700"
                >
                  {item.title}
                </a>
                <div className="text-muted flex flex-wrap items-center gap-x-2 text-[11px] font-semibold">
                  <span>{item.source}</span>
                  <span aria-hidden>·</span>
                  <span>{relativeTxnTime(item.published_at)}</span>
                  {item.topics.slice(0, 3).map((t) => (
                    <span key={t} className="text-accent-700">
                      {prettyTopic(t)}
                    </span>
                  ))}
                </div>

                {/* Why this is here. A feed that asserts relevance without showing
                    its reasoning gives the reader no way to judge or correct it. */}
                {why.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {why.map((m, i) => (
                      <span
                        key={`${m.reason}-${i}`}
                        className={`tag ${m.kind === 'name' ? 'tag-accent' : 'tag-sage'}`}
                        title={
                          m.kind === 'name'
                            ? `Matched the name "${m.reason}"`
                            : `Your fund's asset class — matched "${m.reason}". This is the theme, not the fund's underlying holdings.`
                        }
                      >
                        {m.instruments?.name ?? m.instruments?.symbol}
                        <span className="opacity-70">· {m.reason}</span>
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
