import { cn } from '@/lib/utils';

type Tone = 'gain' | 'loss' | 'flat';

/**
 * The 1a figure tile — uppercase label, Caprasimo figure, optional delta line.
 * Colour comes from the `.stat-tile` component classes rather than utilities so
 * a tile dropped inside an `.on-dark` / `.on-accent` card re-tunes itself.
 */
const toneClass: Record<Tone, string> = {
  gain: 'text-sage-700',
  loss: 'text-accent-700',
  flat: 'text-muted',
};

export function StatPill({
  label,
  value,
  delta,
  tone = 'flat',
  fill = 'card',
}: {
  label: string;
  value: string;
  delta?: string;
  tone?: Tone;
  /** `card` is the bordered cream tile from the mock; the rest are tinted. */
  fill?: 'card' | 'surface' | 'accent' | 'sage';
}) {
  return (
    <div
      className={cn(
        'stat-tile',
        fill === 'surface' && 'stat-tile-surface',
        fill === 'accent' && 'stat-tile-accent',
        fill === 'sage' && 'stat-tile-sage',
      )}
    >
      <div className="stat-tile-label">{label}</div>
      <div className="stat-tile-value">{value}</div>
      {delta && <div className={cn('stat-tile-delta', tone !== 'flat' && toneClass[tone])}>{delta}</div>}
    </div>
  );
}
