import { cx } from '@/lib/format';

/**
 * A small set of parts for isometric drawings. x runs to the lower right, y to
 * the lower left and z up. The parts are drawn in the order given: what is
 * further back has to come first.
 */
const COS = Math.cos(Math.PI / 6);
const round = (value) => Math.round(value * 10) / 10;

export const iso = (x, y, z = 0) => [round((x - y) * COS), round((x + y) / 2 - z)];
const pathOf = (points, end = '') => `M${points.map((point) => iso(...point).join(' ')).join('L')}${end}`;

const TONES = {
  plain: { top: 'color-mix(in srgb, var(--line) 80%, var(--sunken))', left: 'var(--sunken)', right: 'color-mix(in srgb, var(--surface) 70%, var(--canvas))', line: 'var(--line-strong)', opacity: 0.8 },
  accent: { top: 'var(--accent)', left: 'color-mix(in srgb, var(--accent) 55%, var(--canvas))', right: 'color-mix(in srgb, var(--accent) 32%, var(--canvas))', line: 'var(--accent)', opacity: 1 },
  danger: { top: 'var(--danger)', left: 'color-mix(in srgb, var(--danger) 55%, var(--canvas))', right: 'color-mix(in srgb, var(--danger) 32%, var(--canvas))', line: 'var(--danger)', opacity: 1 },
};

/** A box whose nearest-to-the-back corner stands at x, y, z. */
export function Block({ x, y, z = 0, w, d = w, h, tone = 'plain' }) {
  const { top, left, right, line, opacity } = TONES[tone];
  const [x2, y2, z2] = [x + w, y + d, z + h];
  return (
    <g stroke={line} strokeOpacity={opacity} strokeLinejoin="round">
      <path fill={left} d={pathOf([[x, y2, z], [x2, y2, z], [x2, y2, z2], [x, y2, z2]], 'Z')} />
      <path fill={right} d={pathOf([[x2, y, z], [x2, y2, z], [x2, y2, z2], [x2, y, z2]], 'Z')} />
      <path fill={top} d={pathOf([[x, y, z2], [x2, y, z2], [x2, y2, z2], [x, y2, z2]], 'Z')} />
    </g>
  );
}

/** Dots on a plate. */
export function Dots({ size, step = 20, z = 0 }) {
  const steps = Array.from({ length: Math.floor((size * 2) / step) - 1 }, (_, index) => -size + step * (index + 1));
  const d = steps.flatMap((x) => steps.map((y) => `M${iso(x, y, z).join(' ')}h0`)).join('');
  return <path d={d} stroke="var(--line-strong)" strokeOpacity="0.9" strokeWidth="2" strokeLinecap="round" />;
}

/** A line, and optionally something that travels along it. `order` delays it. */
export function Wire({ points, tone = 'accent', isLive = true, order = 0 }) {
  const d = pathOf(points);
  const line = { accent: 'var(--accent)', danger: 'var(--danger)', plain: 'var(--line-strong)' }[tone];
  return (
    <g fill="none" stroke={line} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} strokeWidth="1.5" strokeOpacity="0.55" />
      {isLive && <path d={d} pathLength="100" strokeWidth="3.5" className="art-signal" style={{ '--order': order }} />}
    </g>
  );
}

/** Everything inside moves together while the page scrolls. Higher depth, further up. */
export const Layer = ({ depth, children }) => (
  <g className="art-layer" style={{ '--depth': depth }}>
    {children}
  </g>
);

/** `isHero`: the layers are together at the top of the page and part as it scrolls. */
export function Art({ viewBox = '-230 -215 460 430', isHero, className, children }) {
  return (
    <div aria-hidden className={cx('art', isHero && 'art-hero', className)}>
      <svg viewBox={viewBox} className="h-auto w-full overflow-visible">
        {children}
      </svg>
    </div>
  );
}
