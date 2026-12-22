/** Small 2D maths helpers. The world is x (east) / z (south) with y up. */

export interface Vec2 {
  x: number;
  z: number;
}

export const v2 = (x: number, z: number): Vec2 => ({ x, z });

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.z * b.z;
/** Positive when b is clockwise from a in screen space (x right, z down). */
export const cross = (a: Vec2, b: Vec2): number => a.x * b.z - a.z * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.z);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

export function norm(a: Vec2): Vec2 {
  const l = len(a);
  return l < 1e-9 ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpV(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Heading convention: angle in radians, 0 = +x (east), growing towards +z (south).
 * A direction vector for heading h is (cos h, sin h).
 */
export function headingOf(dir: Vec2): number {
  return Math.atan2(dir.z, dir.x);
}

export function dirOf(heading: number): Vec2 {
  return { x: Math.cos(heading), z: Math.sin(heading) };
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x <= -Math.PI) x += Math.PI * 2;
  return x;
}

/** Signed smallest difference from `from` to `to`. */
export function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

/** Left-hand normal of a direction (towards the driver's left when driving along it). */
export function leftNormal(dir: Vec2): Vec2 {
  // Driving along +x (east), the driver's left is -z (north).
  return { x: dir.z, z: -dir.x };
}

/** Right-hand normal of a direction. */
export function rightNormal(dir: Vec2): Vec2 {
  return { x: -dir.z, z: dir.x };
}

export interface ProjectionResult {
  /** Distance along the segment, clamped to [0, length]. */
  t: number;
  /** Closest point on the segment. */
  point: Vec2;
  /** Perpendicular distance to the segment. */
  distance: number;
  /** Signed lateral offset: positive when the point lies to the left of a->b. */
  side: number;
}

export function projectOnSegment(p: Vec2, a: Vec2, b: Vec2): ProjectionResult {
  const ab = sub(b, a);
  const l = len(ab);
  if (l < 1e-9) {
    return { t: 0, point: a, distance: dist(p, a), side: 0 };
  }
  const dir = scale(ab, 1 / l);
  const t = clamp(dot(sub(p, a), dir), 0, l);
  const point = add(a, scale(dir, t));
  const side = dot(sub(p, point), leftNormal(dir));
  return { t, point, distance: dist(p, point), side };
}

export const kmh = (metresPerSecond: number): number => metresPerSecond * 3.6;
export const ms = (kilometresPerHour: number): number => kilometresPerHour / 3.6;

/** Deterministic, seedable PRNG (mulberry32) so world generation is reproducible. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

/** Catmull-Rom style smoothing of a polyline, used for bends. */
export function smoothPolyline(points: Vec2[], subdivisions = 6): Vec2[] {
  if (points.length < 3) return [...points];
  const out: Vec2[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : points.length - 1];
    for (let s = 1; s <= subdivisions; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  return out;
}

/** Total length of a polyline. */
export function polylineLength(points: readonly Vec2[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
  return total;
}

/** Point and tangent at arc length `s` along a polyline. */
export function samplePolyline(points: readonly Vec2[], s: number): { point: Vec2; tangent: Vec2 } {
  if (points.length === 1) return { point: points[0], tangent: { x: 1, z: 0 } };
  let remaining = Math.max(0, s);
  for (let i = 1; i < points.length; i++) {
    const segLen = dist(points[i - 1], points[i]);
    if (remaining <= segLen || i === points.length - 1) {
      const t = segLen < 1e-9 ? 0 : clamp(remaining / segLen, 0, 1);
      return {
        point: lerpV(points[i - 1], points[i], t),
        tangent: norm(sub(points[i], points[i - 1])),
      };
    }
    remaining -= segLen;
  }
  return { point: points[points.length - 1], tangent: { x: 1, z: 0 } };
}
