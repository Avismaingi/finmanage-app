import { redirect } from 'next/navigation';

import { BottomNav } from '@/components/ds/bottom-nav';
import { DemoBanner } from '@/components/ds/demo-banner';
import { SidebarNav } from '@/components/ds/sidebar-nav';
import { DEMO_USER, isDemoMode } from '@/lib/demo/mode';
import { createClient } from '@/lib/supabase/server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const demo = isDemoMode();

  let userName = DEMO_USER.name;
  let syncedAt: string | null = null;
  let syncSources: string[] = [];

  if (!demo) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    // Middleware already gates this, but guard here too so Server Components
    // below can assume a user exists.
    if (!user) redirect('/login');
    userName = user.email?.split('@')[0] ?? 'there';

    // Freshness for the sidebar's sync card (2a). Cheap: one row per vendor.
    const { data: syncRows } = await supabase
      .from('accounts')
      .select('vendor, last_synced_at')
      .not('last_synced_at', 'is', null)
      .order('last_synced_at', { ascending: false });
    const rows =
      (syncRows as unknown as Array<{ vendor: string; last_synced_at: string }> | null) ?? [];
    syncedAt = rows[0]?.last_synced_at ?? null;
    syncSources = [...new Set(rows.map((r) => r.vendor))].slice(0, 3);
  }

  return (
    /* 2a shell: sidebar | main | (page-owned) attention rail. Full-bleed — both
       rails are flush to the window edges; the main column caps its own reading
       width so very wide displays don't stretch the ledger. */
    <div className="flex min-h-dvh w-full">
      <SidebarNav
        userName={userName}
        userInitials={userName.slice(0, 2).toUpperCase()}
        syncedAt={syncedAt}
        syncSources={syncSources}
      />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        {demo && <DemoBanner />}
        {/* 480px caps the phone-app feel on mobile; from md the main region
            fills the shell and each page lays out its own columns. */}
        <div className="mx-auto w-full max-w-[480px] flex-1 pb-4 md:mx-0 md:max-w-none md:px-7 md:py-6">
          {children}
        </div>
        <BottomNav />
      </div>
    </div>
  );
}
