import { ChevronDown } from 'lucide-react';

import type { PodcastTurn } from '@/lib/demo/podcast';
import { cn } from '@/lib/utils';

const SPEAKER_STYLES = [
  { bg: 'bg-accent-100', text: 'text-accent-900', label: 'text-accent-700' },
  { bg: 'bg-sage-100', text: 'text-sage-900', label: 'text-sage-700' },
] as const;

/**
 * A two-host conversation, read as a transcript — there's no audio to play yet
 * (Phase 5). Collapsed by default: it can run long, especially for "Long"
 * episodes, so it's progressive disclosure rather than a wall of text pushed on
 * everyone. Native <details>/<summary> — no client JS, keyboard- and
 * screen-reader-accessible for free.
 */
export function TranscriptView({ turns }: { turns: PodcastTurn[] }) {
  const speakers = Array.from(new Set(turns.map((t) => t.speaker)));

  return (
    <details className="group rounded-[24px] bg-neutral-100 open:bg-transparent">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-[24px] bg-neutral-100 px-4 py-3 group-open:mb-3 [&::-webkit-details-marker]:hidden">
        <span className="text-[13.5px] font-semibold">Transcript · {turns.length} exchanges</span>
        <ChevronDown size={18} strokeWidth={2.5} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-3">
        {turns.map((turn, i) => {
          const style = SPEAKER_STYLES[speakers.indexOf(turn.speaker) % SPEAKER_STYLES.length];
          return (
            <div key={i} className={cn('rounded-[22px] px-4 py-3', style.bg)}>
              <div
                className={cn('mb-1 text-[10.5px] font-bold uppercase tracking-wide', style.label)}
              >
                {turn.speaker}
              </div>
              <p className={cn('text-[13.5px] leading-relaxed', style.text)}>{turn.text}</p>
            </div>
          );
        })}
      </div>
    </details>
  );
}
