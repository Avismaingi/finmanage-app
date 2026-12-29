import type { Route } from 'next';
import Link from 'next/link';

import { relativeTxnTime } from '@/lib/format';

export interface NewsListItem {
  id: string;
  source: string;
  url: string;
  title: string;
  published_at: string;
  /** Why this item is here — the literal text that matched. */
  reason?: string | null;
  kind?: 'name' | 'theme' | null;
}

/**
 * A compact list of headlines, used wherever news appears outside /news.
 *
 * Carries the match reason through, because the same rule applies everywhere:
 * an item shown as relevant should say what made it relevant. A theme match is
 * the holding's asset class, not its underlying holdings, and the title text
 * says so rather than leaving the reader to assume the stronger claim.
 */
export function NewsList({ items, emptyNote }: { items: NewsListItem[]; emptyNote?: string }) {
  if (items.length === 0) {
    return emptyNote ? <p className="text-muted text-[11.5px]">{emptyNote}</p> : null;
  }
  return (
    <div className="flex flex-col gap-2.5">
      {items.map((item) => (
        <div key={item.id} className="flex flex-col gap-0.5">
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer noopener"
            className="text-[12.5px] font-semibold leading-[1.4] text-text no-underline hover:text-accent-700"
          >
            {item.title}
          </a>
          <div className="text-muted flex flex-wrap items-center gap-x-1.5 text-[10.5px] font-semibold">
            <span>{item.source}</span>
            <span aria-hidden>·</span>
            <span>{relativeTxnTime(item.published_at)}</span>
            {item.reason && (
              <span
                className="text-accent-700"
                title={
                  item.kind === 'theme'
                    ? `Your holding's asset class — matched "${item.reason}". Not its underlying holdings.`
                    : `Matched "${item.reason}"`
                }
              >
                · {item.reason}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** "See all" link into the full feed. */
export function NewsMore({ href = '/news' }: { href?: string }) {
  return (
    <Link href={href as Route} className="text-[11.5px] font-bold text-accent-700">
      See all news →
    </Link>
  );
}
