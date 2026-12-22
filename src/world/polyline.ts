import { type Vec2, add, dist, lerpV, norm, polylineLength, rightNormal, scale, sub } from '../core/math';

/** Offsets a polyline laterally. Positive = to the right of the travel direction. */
export function offsetPolyline(points: readonly Vec2[], offset: number): Vec2[] {
  if (Math.abs(offset) < 1e-9) return points.map((p) => ({ ...p }));
  const out: Vec2[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[i - 1];
    const next = points[i + 1];
    const dirA = prev ? norm(sub(points[i], prev)) : undefined;
    const dirB = next ? norm(sub(next, points[i])) : undefined;
    const nA = dirA ? rightNormal(dirA) : undefined;
    const nB = dirB ? rightNormal(dirB) : undefined;
    let n: Vec2;
    if (nA && nB) {
      const avg = norm({ x: nA.x + nB.x, z: nA.z + nB.z });
      // Miter correction keeps the offset distance constant through the corner.
      const cos = Math.max(0.35, avg.x * nA.x + avg.z * nA.z);
      n = scale(avg, 1 / cos);
    } else {
      n = (nA ?? nB) as Vec2;
    }
    out.push(add(points[i], scale(n, offset)));
  }
  return out;
}

/** Removes `startTrim` metres from the start and `endTrim` from the end of a polyline. */
export function trimPolyline(points: readonly Vec2[], startTrim: number, endTrim: number): Vec2[] {
  const total = polylineLength(points);
  const a = Math.min(Math.max(0, startTrim), Math.max(0, total - 1));
  const b = Math.min(Math.max(0, endTrim), Math.max(0, total - 1 - a));
  return slicePolyline(points, a, total - b);
}

/** The sub-polyline between two arc lengths. */
export function slicePolyline(points: readonly Vec2[], from: number, to: number): Vec2[] {
  const out: Vec2[] = [];
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const segLen = dist(points[i - 1], points[i]);
    const segStart = s;
    const segEnd = s + segLen;
    if (segEnd >= from && segStart <= to && segLen > 1e-9) {
      const t0 = Math.max(0, (from - segStart) / segLen);
      const t1 = Math.min(1, (to - segStart) / segLen);
      const p0 = lerpV(points[i - 1], points[i], t0);
      const p1 = lerpV(points[i - 1], points[i], t1);
      if (out.length === 0) out.push(p0);
      out.push(p1);
    }
    s = segEnd;
  }
  if (out.length < 2) {
    const mid = lerpV(points[0], points[points.length - 1], 0.5);
    return [mid, { ...mid }];
  }
  return out;
}

/** Cubic bezier sampled into a polyline, used for junction connectors. */
export function bezier(p0: Vec2, c0: Vec2, c1: Vec2, p1: Vec2, steps = 10): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * c0.x + 3 * u * t * t * c1.x + t * t * t * p1.x,
      z: u * u * u * p0.z + 3 * u * u * t * c0.z + 3 * u * t * t * c1.z + t * t * t * p1.z,
    });
  }
  return out;
}

/** Arc on a circle, from angle `a0` to `a1`, stepping in the given direction. */
export function arcPoints(centre: Vec2, radius: number, a0: number, a1: number, steps = 12): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push({ x: centre.x + Math.cos(a) * radius, z: centre.z + Math.sin(a) * radius });
  }
  return out;
}
