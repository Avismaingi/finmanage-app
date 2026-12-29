'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Settings } from 'lucide-react';

import { relativeTxnTime } from '@/lib/format';
import { NAV_ITEMS } from '@/lib/nav';
import { cn } from '@/lib/utils';

/**
 * Desktop left rail (2a): 216px at ≥1024, an icon-only 72px rail between 768
 * and 1023 — the mock's middle breakpoint — and hidden below that, where
 * BottomNav takes over.
 */
const ITEM =
  'flex items-center gap-[11px] rounded-pill text-[13.5px] transition-colors lg:px-[14px] lg:py-[10px] max-lg:h-11 max-lg:w-11 max-lg:justify-center';
const ITEM_ACTIVE = 'bg-surface font-bold text-accent-700';
const ITEM_IDLE = 'font-semibold text-neutral-700 hover:bg-neutral-200 hover:text-text';

export function SidebarNav({
  userName,
  userInitials,
  syncedAt,
  syncSources,
}: {
  userName: string;
  userInitials: string;
  /** Newest `accounts.last_synced_at`, for the rail's sync card. */
  syncedAt?: string | null;
  syncSources?: string[];
}) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className="sticky top-0 hidden h-dvh w-[72px] flex-none flex-col gap-1.5 border-r border-divider bg-neutral-100 px-3 py-[22px] md:flex lg:w-[216px] lg:px-4">
      <Link
        href="/dashboard"
        className="font-heading text-[20px] max-lg:text-center max-lg:text-[17px] lg:px-2 lg:pb-[18px]"
      >
        <span className="lg:hidden">F</span>
        <span className="max-lg:hidden">FinManage</span>
      </Link>

      <nav className="flex flex-col gap-1.5">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            title={label}
            aria-current={isActive(href) ? 'page' : undefined}
            className={cn(ITEM, isActive(href) ? ITEM_ACTIVE : ITEM_IDLE)}
          >
            <Icon size={18} strokeWidth={2.75} className="flex-none" />
            <span className="max-lg:hidden">{label}</span>
          </Link>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-1.5">
        <Link
          href="/settings"
          title="Settings"
          aria-current={pathname === '/settings' ? 'page' : undefined}
          className={cn(ITEM, pathname === '/settings' ? ITEM_ACTIVE : ITEM_IDLE)}
        >
          <Settings size={18} strokeWidth={2.75} className="flex-none" />
          <span className="max-lg:hidden">Settings</span>
        </Link>

        {/* Sync card — 2a puts the freshness of the data at the foot of the rail. */}
        {syncedAt && (
          <div className="mt-2 rounded-[20px] bg-sage-200 p-[14px] max-lg:hidden">
            <div className="kicker kicker-sage">Sync</div>
            <div className="mt-1 text-[12px] font-semibold leading-[1.5] text-sage-800">
              {syncSources && syncSources.length > 0 ? `${syncSources.join(' · ')} · ` : ''}
              {relativeTxnTime(syncedAt)}
            </div>
          </div>
        )}

        <div className="flex items-center gap-[11px] rounded-pill px-1 py-2 lg:px-2">
          <div className="grid h-8 w-8 flex-none place-items-center rounded-pill bg-sage-300 text-[12px] font-bold text-sage-900">
            {userInitials}
          </div>
          <span className="truncate text-[13px] font-semibold max-lg:hidden">{userName}</span>
        </div>
      </div>
    </aside>
  );
}
