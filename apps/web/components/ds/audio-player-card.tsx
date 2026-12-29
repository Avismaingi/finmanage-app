'use client';

import { useState } from 'react';
import { Pause, Play } from 'lucide-react';

import { duration as fmtDuration } from '@/lib/format';
import { cn } from '@/lib/utils';

const HEIGHTS = [12, 26, 18, 34, 22, 38, 15, 29, 36, 20, 31, 24, 14, 33, 27, 37, 19, 25, 13, 30];

export function AudioPlayerCard({
  kicker,
  headline,
  durationS,
}: {
  kicker: string;
  headline: string;
  durationS: number;
}) {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(48);

  return (
    <div className="on-accent rounded-[34px] bg-accent px-6 py-[22px]">
      <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider opacity-80">
        <span>{kicker}</span>
        <span className="tag tag-neutral">Auto-generated</span>
      </div>
      <p className="mt-2 font-heading text-[22px] leading-tight" style={{ textWrap: 'pretty' }}>
        {headline}
      </p>
      <div className="mt-[18px] flex items-center gap-4">
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => {
            setPlaying((p) => !p);
            if (!playing) setElapsed(0);
          }}
          className="grid h-[54px] w-[54px] flex-none place-items-center rounded-pill bg-bg text-accent-800 transition-transform active:scale-95"
        >
          {playing ? <Pause size={20} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
        </button>
        <div className="flex-1">
          <div className="flex h-[34px] items-end gap-[3px]" aria-hidden>
            {HEIGHTS.map((h, i) => (
              <div
                key={i}
                className={cn('flex-1 origin-bottom rounded-pill bg-white/85', playing && 'animate-wave')}
                style={{
                  height: h,
                  animationDelay: `${i * 45}ms`,
                  transform: playing ? undefined : 'scaleY(.55)',
                }}
              />
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] font-semibold opacity-70">
            <span>{fmtDuration(elapsed)}</span>
            <span>{fmtDuration(durationS)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
