'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { NAV_ITEMS } from '@/lib/nav';
import { cn } from '@/lib/utils';

/** Mobile only — desktop uses SidebarNav instead. */
export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="sticky bottom-0 z-20 flex gap-1 bg-bg px-4 pb-6 pt-[10px] md:hidden"
      style={{ boxShadow: '0 -1px 0 color-mix(in srgb, var(--color-text) 8%, transparent)' }}
    >
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex flex-1 flex-col items-center gap-1 text-[10.5px]',
              active ? 'font-bold text-accent' : 'text-muted font-semibold',
            )}
          >
            <Icon size={23} strokeWidth={2.75} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
