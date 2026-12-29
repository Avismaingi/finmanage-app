import Link from 'next/link';
import { Play } from 'lucide-react';

import { AudioPlayerCard } from '@/components/ds/audio-player-card';
import { ScreenHeader } from '@/components/ds/screen-header';
import { TranscriptView } from '@/components/ds/transcript-view';
import { getEpisodes } from '@/lib/demo/db';
import { isDemoMode } from '@/lib/demo/mode';
import { PODCAST_LENGTHS, getPodcastScript, type PodcastLength } from '@/lib/demo/podcast';
import { duration, relativeTxnTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const LENGTHS = Object.keys(PODCAST_LENGTHS) as PodcastLength[];

export default async function BriefingPage({
  searchParams,
}: {
  searchParams: Promise<{ length?: string }>;
}) {
  const demo = isDemoMode();
  const requested = (await searchParams).length;
  const length: PodcastLength = LENGTHS.includes(requested as PodcastLength)
    ? (requested as PodcastLength)
    : 'standard';

  if (demo) {
    const script = await getPodcastScript(length);
    const episodes = getEpisodes();
    const headline = script.turns[0]?.text.slice(0, 90) ?? "Today's briefing";

    return (
      <main className="md:mx-auto md:max-w-[760px]">
        <ScreenHeader kicker="Briefing" title="Your money, out loud" />

        <div className="mx-5 mt-4 flex gap-[7px] md:mx-0">
          {LENGTHS.map((l) => (
            <Link
              key={l}
              href={{ pathname: '/briefing', query: { length: l } }}
              className={cn('tag tag-lg', l === length ? 'tag-solid' : 'tag-neutral')}
            >
              {PODCAST_LENGTHS[l].label}
            </Link>
          ))}
        </div>

        <div className="mx-5 mt-3 md:mx-0">
          <AudioPlayerCard
            kicker={script.source === 'gemini' ? 'Today · two hosts · written by Gemini' : 'Today · two hosts'}
            headline={headline}
            durationS={script.estimatedDurationS}
          />
          <p className="text-muted mt-2 text-[11px]">
            Script preview — this is what would be spoken. Real audio (Kokoro TTS) lands in Phase 5,
            so there&apos;s nothing to actually play yet.
          </p>
        </div>

        <div className="mx-5 mt-5 md:mx-0">
          <TranscriptView turns={script.turns} />
        </div>

        <div className="mt-6 flex items-baseline justify-between px-6 md:px-0">
          <h4 className="text-[17px]">Earlier</h4>
          <span className="text-[11.5px] font-semibold text-accent-700">Daily · 7am</span>
        </div>
        <div className="mx-5 mt-2 flex flex-col gap-2 md:mx-0">
          {episodes.map((e) => (
            <div
              key={e.id}
              className="flex items-center gap-[14px] rounded-[26px] bg-surface px-4 py-[13px]"
            >
              <div className="grid h-10 w-10 flex-none place-items-center rounded-pill bg-accent-200 text-accent-800">
                <Play size={15} fill="currentColor" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold">{e.title}</div>
                <div className="text-muted text-[11px]">
                  {relativeTxnTime(e.airedOn)} · {duration(e.durationS)} · {e.subtitle}
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="md:mx-auto md:max-w-[760px]">
      <ScreenHeader kicker="Briefing" title="Your money, out loud" />
      {/* 1a puts the briefing on the ink card — the one dark surface in the
          system, reserved for the thing you are meant to press play on. */}
      <div className="on-dark mx-5 mt-4 rounded-[26px] bg-text px-6 py-6 md:mx-0">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 flex-none place-items-center rounded-pill bg-accent">
            <Play size={18} fill="currentColor" className="text-bg" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="font-heading text-[17px] leading-tight">Your morning briefing</div>
            <div className="kicker mt-0.5">Arrives 7am IST</div>
          </div>
        </div>
        <p className="mt-4 text-[13px] leading-[1.6]">
          A short spoken recap of the day: what moved, what you spent, what needs you.
        </p>
        <p className="text-muted mt-2 text-[11.5px] leading-[1.55]">
          Generated locally (Kokoro TTS), published to an in-app player and a private podcast RSS
          feed you can subscribe to in any podcast app. Built in Phase 5.
        </p>
      </div>
    </main>
  );
}
