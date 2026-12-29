/**
 * Shaped like the real dashboard so the page doesn't jump when data lands —
 * a plain spinner would. Mirrors the 2a shell: main column with a side-by-side
 * hero row, then the activity panel, and the attention rail as its own
 * full-height column at ≥1024.
 *
 * Keep this in step with `page.tsx`. It drifted once already: it still described
 * the old `md:grid-cols-[1fr_360px]` layout after the shell was rebuilt, so the
 * skeleton and the page disagreed about where everything was.
 */
export default function DashboardLoading() {
  return (
    <main aria-busy aria-label="Loading your dashboard" className="animate-pulse lg:flex lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col md:gap-[18px] lg:mx-auto lg:max-w-[1080px]">
        <header className="flex items-center justify-between px-6 pt-4 md:px-0 md:pt-0">
          <div className="flex flex-col gap-2">
            <div className="h-3 w-24 rounded-pill bg-neutral-300/70 md:hidden" />
            <div className="h-6 w-44 rounded-pill bg-neutral-300/70" />
          </div>
          <div className="h-[42px] w-[42px] rounded-pill bg-neutral-300/70 md:hidden" />
        </header>

        {/* hero row: net worth (1.5) beside the two stat tiles (1) */}
        <div className="lg:flex lg:items-stretch lg:gap-4">
          <div className="mx-5 mt-5 h-[176px] rounded-[32px] bg-surface md:mx-0 md:mt-0 lg:flex-[1.5]" />
          <div className="mt-4 flex gap-[11px] px-5 md:px-0 lg:mt-0 lg:w-0 lg:flex-1 lg:flex-col lg:gap-4">
            <div className="h-[80px] flex-1 rounded-[24px] border border-divider bg-card" />
            <div className="h-[80px] flex-1 rounded-[24px] bg-accent-200/60" />
          </div>
        </div>

        {/* activity panel */}
        <section className="mx-5 mt-4 rounded-[28px] border border-divider bg-card px-5 pb-4 pt-4 md:mx-0 md:mt-0">
          <div className="h-4 w-32 rounded-pill bg-neutral-300/70" />
          <div className="mt-4 flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-[13px]">
                <div className="h-[38px] w-[38px] flex-none rounded-pill bg-neutral-300/70" />
                <div className="h-3 flex-1 rounded-pill bg-neutral-300/50" />
                <div className="h-3 w-16 flex-none rounded-pill bg-neutral-300/50" />
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* attention rail */}
      <aside className="mx-5 mt-6 flex flex-col gap-4 md:mx-0 lg:-mr-7 lg:-mt-6 lg:ml-7 lg:mt-0 lg:h-dvh lg:w-[284px] lg:flex-none lg:border-l lg:border-divider lg:bg-neutral-100 lg:px-5 lg:py-6">
        <div className="h-[84px] rounded-[26px] bg-neutral-300/60" />
        <div className="h-[150px] rounded-[26px] border border-divider bg-card" />
      </aside>
    </main>
  );
}
