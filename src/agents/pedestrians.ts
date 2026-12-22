import {
  type Vec2,
  add,
  dirOf,
  dist,
  dot,
  headingOf,
  lerpV,
  makeRng,
  norm,
  rightNormal,
  scale,
  sub,
} from '../core/math';
import { totalWidth } from '../world/cross-section';
import type { SignalController } from '../world/signals';
import type { WorldGraph } from '../world/types';

export type CrossingKind = 'ZEBRA' | 'LIGHT' | 'TRAM' | 'KIEZ';

export interface Crossing {
  id: string;
  kind: CrossingKind;
  /** Kerb points on each side of the carriageway. */
  a: Vec2;
  b: Vec2;
  centre: Vec2;
  roadId: string;
  junctionId?: string;
  approachId?: string;
  width: number;
}

export interface Pedestrian {
  id: string;
  pos: Vec2;
  heading: number;
  speed: number;
  from: Vec2;
  to: Vec2;
  progress: number;
  state: 'WAITING' | 'CROSSING' | 'DONE';
  crossingId: string;
  child: boolean;
  waitUntil: number;
  hadToStop: boolean;
  phase: number;
}

export interface VehicleQuery {
  id: string;
  pos: Vec2;
  heading: number;
  speed: number;
  isEgo: boolean;
}

const WALK_SPEED = 1.35;
const CHILD_SPEED = 3.4;

export class PedestrianSystem {
  readonly crossings: Crossing[] = [];
  readonly pedestrians: Pedestrian[] = [];
  /** Drills switch this off so only the scripted pedestrians exist. */
  spawning = true;
  private rng: () => number;
  private counter = 0;

  constructor(private graph: WorldGraph, private signals: SignalController, seed: number) {
    this.rng = makeRng(seed ^ 0x51ed2701);
    this.buildCrossings();
  }

  private buildCrossings(): void {
    for (const feature of this.graph.features) {
      if (feature.kind !== 'ZEBRA' && feature.kind !== 'TRAM_STOP' && feature.kind !== 'BUS_STOP') continue;
      const road = this.graph.roads.get(feature.roadId);
      if (!road) continue;
      const half = totalWidth(road) / 2;
      const normal = rightNormal(dirOf(feature.heading));
      this.crossings.push({
        id: `cross_${feature.id}`,
        kind: feature.kind === 'ZEBRA' ? 'ZEBRA' : 'TRAM',
        a: add(feature.pos, scale(normal, -half)),
        b: add(feature.pos, scale(normal, half)),
        centre: feature.pos,
        roadId: feature.roadId,
        width: feature.width ?? 4,
      });
    }
    // Pedestrian crossings at every signalled junction approach.
    for (const junction of this.graph.junctions.values()) {
      if (junction.control !== 'TRAFFIC_LIGHT') continue;
      for (const approach of junction.approaches) {
        const road = this.graph.roads.get(approach.roadId);
        if (!road) continue;
        const half = totalWidth(road) / 2;
        const dir = dirOf(approach.heading);
        const centre = add(approach.pos, scale(dir, -3.5));
        const normal = rightNormal(dir);
        this.crossings.push({
          id: `cross_${junction.id}_${approach.id}`,
          kind: 'LIGHT',
          a: add(centre, scale(normal, -half)),
          b: add(centre, scale(normal, half)),
          centre,
          roadId: approach.roadId,
          junctionId: junction.id,
          approachId: approach.id,
          width: 4,
        });
      }
    }
  }

  /** Keeps a few pedestrians waiting at crossings near the player. */
  populate(near: Vec2, maxActive: number): void {
    if (!this.spawning) return;
    const active = this.pedestrians.filter((p) => p.state !== 'DONE').length;
    if (active >= maxActive) return;
    const nearby = this.crossings.filter((c) => dist(c.centre, near) < 220);
    if (nearby.length === 0) return;
    const crossing = nearby[Math.floor(this.rng() * nearby.length)];
    const already = this.pedestrians.filter((p) => p.crossingId === crossing.id && p.state !== 'DONE').length;
    if (already >= 3) return;
    const fromA = this.rng() < 0.5;
    this.spawn(crossing, fromA, false);
  }

  private spawn(crossing: Crossing, fromA: boolean, child: boolean): Pedestrian {
    const from = fromA ? crossing.a : crossing.b;
    const to = fromA ? crossing.b : crossing.a;
    const pedestrian: Pedestrian = {
      id: `ped_${this.counter++}`,
      pos: { ...from },
      heading: headingOf(norm(sub(to, from))),
      speed: 0,
      from,
      to,
      progress: 0,
      state: 'WAITING',
      crossingId: crossing.id,
      child,
      waitUntil: 0,
      hadToStop: false,
      phase: this.rng() * Math.PI * 2,
    };
    this.pedestrians.push(pedestrian);
    return pedestrian;
  }

  /** Puts a pedestrian on an existing crossing, used by the drills. */
  spawnOnCrossing(crossingId: string, options: { fromA?: boolean; crossing?: boolean; waitSeconds?: number; time?: number } = {}): Pedestrian | undefined {
    const crossing = this.crossings.find((c) => c.id === crossingId);
    if (!crossing) return undefined;
    const pedestrian = this.spawn(crossing, options.fromA ?? true, false);
    if (options.crossing) {
      pedestrian.state = 'CROSSING';
      pedestrian.speed = WALK_SPEED;
    } else {
      pedestrian.waitUntil = (options.time ?? 0) + (options.waitSeconds ?? 2.5);
    }
    return pedestrian;
  }

  /** The nearest pedestrian on the road ahead, whatever the reason (hazard warning). */
  hazardAhead(pos: Vec2, heading: number, maxDistance = 40): { distance: number; child: boolean } | undefined {
    const dir = dirOf(heading);
    let best: { distance: number; child: boolean } | undefined;
    for (const pedestrian of this.pedestrians) {
      if (pedestrian.state !== 'CROSSING') continue;
      const delta = sub(pedestrian.pos, pos);
      const forward = dot(delta, dir);
      const lateral = Math.abs(dot(delta, rightNormal(dir)));
      if (forward < 0 || forward > maxDistance || lateral > 4) continue;
      if (!best || forward < best.distance) best = { distance: forward, child: pedestrian.child };
    }
    return best;
  }

  /** A child running out between parked cars (RULES.md §5). */
  spawnChild(pos: Vec2, towards: Vec2): Pedestrian {
    const crossing: Crossing = {
      id: `cross_child_${this.counter}`,
      kind: 'KIEZ',
      a: pos,
      b: towards,
      centre: lerpV(pos, towards, 0.5),
      roadId: '',
      width: 2,
    };
    this.crossings.push(crossing);
    const child = this.spawn(crossing, true, true);
    child.state = 'CROSSING';
    child.speed = CHILD_SPEED;
    return child;
  }

  update(dt: number, time: number, vehicles: VehicleQuery[]): void {
    for (const pedestrian of this.pedestrians) {
      if (pedestrian.state === 'DONE') continue;
      const crossing = this.crossings.find((c) => c.id === pedestrian.crossingId);
      if (!crossing) {
        pedestrian.state = 'DONE';
        continue;
      }
      if (pedestrian.state === 'WAITING') {
        if (pedestrian.waitUntil === 0) pedestrian.waitUntil = time + 1 + this.rng() * 5;
        if (time < pedestrian.waitUntil) continue;
        if (this.mayCross(crossing, pedestrian, time, vehicles)) {
          pedestrian.state = 'CROSSING';
          pedestrian.speed = pedestrian.child ? CHILD_SPEED : WALK_SPEED * (0.85 + this.rng() * 0.4);
        }
        continue;
      }
      // Crossing: stop if a car is about to run them over.
      const threat = vehicles.find(
        (v) => v.speed > 2.2 && dist(v.pos, pedestrian.pos) < 7 && dot(sub(pedestrian.pos, v.pos), dirOf(v.heading)) > 0,
      );
      if (threat && !pedestrian.child) {
        pedestrian.hadToStop = true;
        pedestrian.speed = 0;
      } else if (pedestrian.speed === 0) {
        pedestrian.speed = WALK_SPEED;
      }
      const total = dist(pedestrian.from, pedestrian.to) || 1;
      pedestrian.progress += (pedestrian.speed * dt) / total;
      pedestrian.pos = lerpV(pedestrian.from, pedestrian.to, Math.min(1, pedestrian.progress));
      if (pedestrian.progress >= 1) {
        pedestrian.state = 'DONE';
        pedestrian.speed = 0;
      }
    }
    if (this.pedestrians.length > 90) {
      for (let i = this.pedestrians.length - 1; i >= 0 && this.pedestrians.length > 60; i--) {
        if (this.pedestrians[i].state === 'DONE') this.pedestrians.splice(i, 1);
      }
    }
  }

  private mayCross(crossing: Crossing, pedestrian: Pedestrian, time: number, vehicles: VehicleQuery[]): boolean {
    if (crossing.kind === 'LIGHT' && crossing.junctionId && crossing.approachId) {
      const junction = this.graph.junctions.get(crossing.junctionId);
      if (junction) return this.signals.pedestrianGreen(junction, crossing.approachId, time);
    }
    // At a zebra crossing pedestrians have priority, so they step out unless a car is very close.
    const closest = vehicles
      .map((v) => ({ v, d: dist(v.pos, crossing.centre) }))
      .filter(({ v, d }) => d < 45 && dot(sub(crossing.centre, v.pos), dirOf(v.heading)) > 0)
      .sort((a, b) => a.d - b.d)[0];
    if (!closest) return true;
    if (closest.v.speed < 1.5) return true;
    const timeToArrive = closest.d / Math.max(1, closest.v.speed);
    void pedestrian;
    return crossing.kind === 'ZEBRA' ? timeToArrive > 2.2 : timeToArrive > 5;
  }

  /** The crossing in front of a vehicle, with what the pedestrians there are doing. */
  crossingAhead(
    pos: Vec2,
    heading: number,
    maxDistance = 55,
  ): { crossing: Crossing; distance: number; pedestrianOn: boolean; pedestrianWaiting: boolean; pedestrianHadToStop: boolean } | undefined {
    const dir = dirOf(heading);
    let best: { crossing: Crossing; distance: number } | undefined;
    for (const crossing of this.crossings) {
      const delta = sub(crossing.centre, pos);
      const forward = dot(delta, dir);
      const lateral = Math.abs(dot(delta, rightNormal(dir)));
      // Keep reporting the crossing for a while after passing it, so the exam and the
      // drills can tell that it has been dealt with.
      if (forward < -14 || forward > maxDistance || lateral > crossing.width + 8) continue;
      // Prefer the crossing we are approaching or driving over; a crossing already left
      // behind only counts when there is nothing ahead (otherwise it hides the next one).
      const ahead = forward >= -6;
      const bestAhead = best !== undefined && best.distance >= -6;
      const better =
        !best ||
        (ahead && !bestAhead) ||
        (ahead && bestAhead && forward < best.distance) ||
        (!ahead && !bestAhead && forward > best.distance);
      if (better) best = { crossing, distance: forward };
    }
    if (!best) return undefined;
    const peds = this.pedestrians.filter((p) => p.crossingId === best.crossing.id && p.state !== 'DONE');
    const onCrossing = peds.some(
      (p) => p.state === 'CROSSING' && dist(p.pos, best!.crossing.centre) < best!.crossing.width / 2 + 6.5,
    );
    return {
      crossing: best.crossing,
      distance: best.distance,
      pedestrianOn: onCrossing,
      pedestrianWaiting: peds.some((p) => p.state === 'WAITING'),
      pedestrianHadToStop: peds.some((p) => p.hadToStop && p.state === 'CROSSING'),
    };
  }

  /** Pedestrians an AI vehicle has to stop for. */
  obstacleFor(pos: Vec2, heading: number): number | null {
    const info = this.crossingAhead(pos, heading, 40);
    if (!info) return null;
    if (!info.pedestrianOn && !info.pedestrianWaiting) return null;
    if (info.distance < -1) return null;
    return Math.max(0, info.distance - 3.5);
  }

  reset(): void {
    this.pedestrians.length = 0;
  }
}
