export default function BriefingLoading() {
  return (
    <main aria-busy aria-label="Loading today's briefing" className="md:mx-auto md:max-w-[760px]">
      <div className="px-6 pt-4 md:px-0">
        <p className="kicker">Briefing</p>
        <h1 className="mt-0.5 text-[24px]">Your money, out loud</h1>
      </div>
      <div className="animate-pulse">
        <div className="mx-5 mt-4 flex gap-[7px] md:mx-0">
          <div className="h-[26px] w-16 rounded-pill bg-neutral-200/70" />
          <div className="h-[26px] w-20 rounded-pill bg-neutral-200/70" />
          <div className="h-[26px] w-16 rounded-pill bg-neutral-200/70" />
        </div>
        <div className="mx-5 mt-3 h-[150px] rounded-[34px] bg-accent/50 md:mx-0" />
        <div className="mx-5 mt-5 h-[52px] rounded-[24px] bg-neutral-100 md:mx-0" />
      </div>
    </main>
  );
}
