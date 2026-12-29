export default function ReportLoading() {
  return (
    <main aria-busy aria-label="Loading today's report" className="md:mx-auto md:max-w-[760px]">
      <div className="px-6 pt-4 md:px-0">
        <p className="kicker">Report</p>
        <h1 className="mt-0.5 text-[24px]">Writing today&apos;s report…</h1>
      </div>
      <div className="animate-pulse">
        <div className="mx-5 mt-4 h-[168px] rounded-[32px] bg-sage-200/60 md:mx-0" />
        <div className="mt-4 flex gap-[9px] px-5 md:px-0">
          <div className="h-[70px] flex-1 rounded-[24px] bg-surface/70" />
          <div className="h-[70px] flex-1 rounded-[24px] bg-surface/70" />
          <div className="h-[70px] flex-1 rounded-[24px] bg-surface/70" />
        </div>
        <div className="mx-6 mt-8 flex flex-col gap-4 md:mx-0">
          <div className="h-[26px] rounded-pill bg-neutral-200/70" />
          <div className="h-[26px] w-[85%] rounded-pill bg-neutral-200/70" />
          <div className="h-[26px] w-[70%] rounded-pill bg-neutral-200/70" />
        </div>
      </div>
    </main>
  );
}
