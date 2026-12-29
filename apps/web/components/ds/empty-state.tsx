import Link from 'next/link';
import type { Route } from 'next';
import type { LucideIcon } from 'lucide-react';

/**
 * An empty list, framed as the good news it usually is (1a).
 *
 * A sage circle and a calm sentence rather than a warning: "nothing to review"
 * means the categoriser managed, and "no transactions in this period" is a fact
 * about the window, not a fault. The one action that would fill it sits below,
 * so the state is never a dead end.
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: { label: string; href: string };
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="grid h-[52px] w-[52px] place-items-center rounded-pill bg-sage-200 text-sage-900">
        <Icon size={22} strokeWidth={2.5} aria-hidden />
      </div>
      <p className="mt-3 font-heading text-[17px]">{title}</p>
      <p className="text-muted mt-1 max-w-[42ch] text-[12.5px] leading-[1.55]">{body}</p>
      {action && (
        <Link href={action.href as Route} className="btn btn-secondary mt-4">
          {action.label}
        </Link>
      )}
    </div>
  );
}
