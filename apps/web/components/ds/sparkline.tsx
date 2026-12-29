/** Minimal inline sparkline matching the Organic mockups (stroke 2.75, 10% fill). */
export function Sparkline({
  points,
  stroke = 'var(--color-accent)',
  height = 56,
  className,
}: {
  points: number[];
  stroke?: string;
  height?: number;
  className?: string;
}) {
  if (points.length < 2) return null;
  const w = 300;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = w / (points.length - 1);
  const coords = points.map((p, i) => [i * step, height - ((p - min) / span) * (height - 8) - 4]);
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w} ${height} L0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${w} ${height}`}
      preserveAspectRatio="none"
      className={className}
      style={{ width: '100%', height, display: 'block' }}
    >
      <path d={area} fill={stroke} opacity={0.1} />
      <path d={line} fill="none" stroke={stroke} strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
