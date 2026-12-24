/**
 * The smoke: a ribbon of six stripes, one for each part of a match score, in
 * the order the scorer lists them (REASON_COLORS in jobs/match-score.tsx).
 *
 * The shape is worked out here from a centre line and a width that changes
 * along it. A stroked path cannot do that, and the ribbon has to start as
 * narrow as the lamp's spout.
 */

const STRIPES = ["mulberry", "raspberry", "blush", "tangerine", "jade", "cobalt"] as const;

/** Samples between two points of the centre line. */
const STEPS = 7;

export type RibbonPoint = { x: number; y: number; width: number };

type Sample = RibbonPoint & { nx: number; ny: number };

function spline(a: number, b: number, c: number, d: number, t: number): number {
  return (
    0.5 *
    (2 * b +
      (c - a) * t +
      (2 * a - 5 * b + 4 * c - d) * t * t +
      (3 * b - a - 3 * c + d) * t * t * t)
  );
}

/** A Catmull-Rom curve through the points, with the normal at each sample. */
function sample(points: RibbonPoint[]): Sample[] {
  const at = (index: number) => points[Math.min(points.length - 1, Math.max(0, index))];
  const line: RibbonPoint[] = [];

  for (let index = 0; index < points.length - 1; index++) {
    const [a, b, c, d] = [at(index - 1), at(index), at(index + 1), at(index + 2)];
    for (let step = 0; step < STEPS; step++) {
      const t = step / STEPS;
      line.push({
        x: spline(a.x, b.x, c.x, d.x, t),
        y: spline(a.y, b.y, c.y, d.y, t),
        width: b.width + (c.width - b.width) * t,
      });
    }
  }
  line.push(points[points.length - 1]);

  return line.map((point, index) => {
    const before = line[Math.max(0, index - 1)];
    const after = line[Math.min(line.length - 1, index + 1)];
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const length = Math.hypot(dx, dy) || 1;
    return { ...point, nx: -dy / length, ny: dx / length };
  });
}

const n = (value: number) => Math.round(value * 10) / 10;

/** Quadratic curves through the midpoints, so few samples still look smooth. */
function smooth(points: { x: number; y: number }[], start: "M" | "L"): string {
  let path = `${start}${n(points[0].x)} ${n(points[0].y)}`;
  for (let index = 1; index < points.length - 1; index++) {
    const { x, y } = points[index];
    const next = points[index + 1];
    path += `Q${n(x)} ${n(y)} ${n((x + next.x) / 2)} ${n((y + next.y) / 2)}`;
  }
  const last = points[points.length - 1];
  return `${path}L${n(last.x)} ${n(last.y)}`;
}

/** The area between two offsets from the centre line, as shares of the width. */
function band(line: Sample[], from: number, to: number, extra = 0): string {
  const side = (offset: number) =>
    line.map(({ x, y, width, nx, ny }) => {
      const distance = offset * width + Math.sign(offset) * extra;
      return { x: x + nx * distance, y: y + ny * distance };
    });
  return `${smooth(side(from), "M")}${smooth(side(to).reverse(), "L")}Z`;
}

/**
 * Draws the ribbon as <g>, for use inside an <svg>. `crossing` is the index of
 * the point where it passes over itself: what follows is drawn on top, with an
 * edge in the background's colour so the overlap reads as over and under.
 */
export function SmokeRibbon({
  id,
  points,
  crossing,
  edge = "var(--field)",
  from = 0,
}: {
  /** Unique on the page: the drawing-in masks are referenced by id. */
  id: string;
  points: RibbonPoint[];
  crossing?: number;
  edge?: string;
  /** How many parts were drawn before this one: it waits its turn after them. */
  from?: number;
}) {
  const line = sample(points);
  const cut = crossing === undefined ? line.length : crossing * STEPS;
  // They share two samples, so no gap shows where one hands over to the other.
  const parts = [line.slice(0, cut + 2), line.slice(cut)].filter((part) => part.length > 2);
  const reach = Math.max(...points.map((point) => point.width)) + 60;

  return (
    <g>
      {parts.map((part, index) => (
        <g key={index} mask={`url(#${id}-${index})`}>
          <mask
            id={`${id}-${index}`}
            maskUnits="userSpaceOnUse"
            x={-400}
            y={-600}
            width={2400}
            height={1800}
          >
            <path
              d={smooth(part, "M")}
              fill="none"
              stroke="#fff"
              strokeWidth={reach}
              pathLength={1}
              strokeDasharray="1.01 1.01"
              className="smoke-draw"
              style={{ "--i": from + index } as React.CSSProperties}
            />
          </mask>
          {index > 0 ? <path d={band(part.slice(4), -0.5, 0.5, 7)} fill={edge} /> : null}
          {STRIPES.map((stripe, position) => (
            <path
              key={stripe}
              d={band(part, position / 6 - 0.5, (position + 1) / 6 - 0.5)}
              fill={`var(--${stripe})`}
              // Closes the hairline between neighbouring stripes.
              stroke={`var(--${stripe})`}
              strokeWidth={0.6}
            />
          ))}
        </g>
      ))}
    </g>
  );
}

/** The ribbon pulled straight: the same six stripes as a rule across the page. */
export function StripeRule({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {STRIPES.map((stripe) => (
        <div key={stripe} className="h-1.5 md:h-2" style={{ background: `var(--${stripe})` }} />
      ))}
    </div>
  );
}
