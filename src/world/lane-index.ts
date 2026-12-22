import { type Vec2, dist, headingOf, norm, projectOnSegment, sub } from '../core/math';
import type { Lane, LaneKind, WorldGraph } from './types';

export interface LaneHit {
  lane: Lane;
  /** Arc length along the lane. */
  s: number;
  /** Signed lateral offset, positive = the point is left of the lane centre line. */
  side: number;
  distance: number;
  /** Lane direction at the hit point. */
  heading: number;
}

interface Entry {
  laneId: string;
  segment: number;
  a: Vec2;
  b: Vec2;
  /** Arc length at `a`. */
  s0: number;
}

const CELL = 24;

/** Uniform grid over all lane segments, so locating the car is cheap every frame. */
export class LaneIndex {
  private cells = new Map<string, Entry[]>();
  private cumulative = new Map<string, number[]>();

  constructor(private graph: WorldGraph, kinds: LaneKind[] = ['CAR', 'TRAM', 'BIKE', 'PARKING']) {
    const allowed = new Set(kinds);
    for (const lane of graph.lanes.values()) {
      if (!allowed.has(lane.kind)) continue;
      const sums: number[] = [0];
      for (let i = 1; i < lane.path.length; i++) {
        const a = lane.path[i - 1];
        const b = lane.path[i];
        const entry: Entry = { laneId: lane.id, segment: i - 1, a, b, s0: sums[i - 1] };
        sums.push(sums[i - 1] + dist(a, b));
        this.insert(entry);
      }
      this.cumulative.set(lane.id, sums);
    }
  }

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private insert(entry: Entry): void {
    const minX = Math.min(entry.a.x, entry.b.x);
    const maxX = Math.max(entry.a.x, entry.b.x);
    const minZ = Math.min(entry.a.z, entry.b.z);
    const maxZ = Math.max(entry.a.z, entry.b.z);
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        const key = this.key(cx, cz);
        const list = this.cells.get(key) ?? [];
        list.push(entry);
        this.cells.set(key, list);
      }
    }
  }

  /** All lanes whose centre line passes within `radius` of `pos`. */
  candidates(pos: Vec2, radius = CELL): LaneHit[] {
    const hits = new Map<string, LaneHit>();
    const cells = Math.max(1, Math.ceil(radius / CELL));
    const cx0 = Math.floor(pos.x / CELL);
    const cz0 = Math.floor(pos.z / CELL);
    for (let cx = cx0 - cells; cx <= cx0 + cells; cx++) {
      for (let cz = cz0 - cells; cz <= cz0 + cells; cz++) {
        for (const entry of this.cells.get(this.key(cx, cz)) ?? []) {
          const projection = projectOnSegment(pos, entry.a, entry.b);
          if (projection.distance > radius) continue;
          const lane = this.graph.lanes.get(entry.laneId);
          if (!lane) continue;
          const existing = hits.get(lane.id);
          if (existing && existing.distance <= projection.distance) continue;
          hits.set(lane.id, {
            lane,
            s: entry.s0 + projection.t,
            side: projection.side,
            distance: projection.distance,
            heading: headingOf(norm(sub(entry.b, entry.a))),
          });
        }
      }
    }
    return [...hits.values()].sort((a, b) => a.distance - b.distance);
  }

  /** Position and heading at an arc length along a lane. */
  pointAt(lane: Lane, s: number): { point: Vec2; heading: number } {
    const sums = this.cumulative.get(lane.id);
    if (!sums) return { point: lane.path[0], heading: 0 };
    const clamped = Math.max(0, Math.min(s, sums[sums.length - 1]));
    let i = 1;
    while (i < sums.length - 1 && sums[i] < clamped) i++;
    const segStart = sums[i - 1];
    const segLen = sums[i] - segStart || 1;
    const t = (clamped - segStart) / segLen;
    const a = lane.path[i - 1];
    const b = lane.path[i];
    return {
      point: { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t },
      heading: headingOf(norm(sub(b, a))),
    };
  }
}
