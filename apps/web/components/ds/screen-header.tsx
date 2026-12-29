import type { ReactNode } from 'react';

export function ScreenHeader({
  kicker,
  title,
  action,
}: {
  kicker: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between px-6 pt-4">
      <div>
        <p className="kicker">{kicker}</p>
        <h1 className="mt-0.5 text-[24px]">{title}</h1>
      </div>
      {action}
    </header>
  );
}
