import { type Vec2, angleDiff, headingOf, norm, rightNormal, samplePolyline, scale, sub, add } from '../core/math';
import type { IndicatorState, RoadUserKind } from '../rules/types';
import type { Lane, LaneLink, Manoeuvre, WorldGraph } from '../world/types';

export interface PathSegment {
  kind: 'LANE' | 'LINK';
  id: string;
  path: Vec2[];
  length: number;
  speedLimit: number;
  junctionId?: string;
  manoeuvre?: Manoeuvre;
  /** The approach the link starts from. */
  approachId?: string;
}

export interface Agent {
  id: string;
  kind: RoadUserKind;
  pos: Vec2;
  heading: number;
  speed: number;
  desiredSpeed: number;
  segment: PathSegment;
  next?: PathSegment;
  s: number;
  lateral: number;
  targetLateral: number;
  indicator: IndicatorState;
  hazardLights: boolean;
  braking: boolean;
  colour: number;
  length: number;
  width: number;
  /** Takes other people's right of way now and then. */
  imperfect: boolean;
  /** Seconds spent standing still at a junction. */
  waiting: number;
  stoppedForSign: boolean;
  dwellUntil: number;
  siren: boolean;
  despawn: boolean;
  /** Stable pseudo-random number per agent, for tie-breaks. */
  jitter: number;
}

export const AGENT_SIZES: Record<RoadUserKind, { length: number; width: number }> = {
  CAR: { length: 4.4, width: 1.82 },
  TRUCK: { length: 9.5, width: 2.5 },
  BUS: { length: 11.8, width: 2.55 },
  TRAM: { length: 26, width: 2.4 },
  BIKE: { length: 1.8, width: 0.62 },
  PEDESTRIAN: { length: 0.5, width: 0.5 },
  EMERGENCY: { length: 5.6, width: 2.1 },
};

export function laneSegment(lane: Lane): PathSegment {
  return {
    kind: 'LANE',
    id: lane.id,
    path: lane.path,
    length: lane.length,
    speedLimit: lane.speedLimit,
  };
}

export function linkSegment(link: LaneLink): PathSegment {
  return {
    kind: 'LINK',
    id: link.id,
    path: link.path,
    length: link.length,
    speedLimit: link.manoeuvre === 'STRAIGHT' ? 50 : 25,
    junctionId: link.junctionId,
    manoeuvre: link.manoeuvre,
    approachId: link.fromApproach,
  };
}

/** Picks the next segment after the given one, weighted towards going straight. */
export function chooseNext(
  graph: WorldGraph,
  segment: PathSegment,
  rng: () => number,
  preferLane?: (laneId: string) => boolean,
): PathSegment | undefined {
  if (segment.kind === 'LANE') {
    const links = graph.outLinks.get(segment.id) ?? [];
    if (links.length === 0) return undefined;
    const allowed = preferLane ? links.filter((l) => preferLane(l.toLane)) : [];
    const pool = allowed.length > 0 ? allowed : links;
    const weights = pool.map((l) => (l.manoeuvre === 'STRAIGHT' ? 3 : l.manoeuvre === 'U_TURN' ? 0.05 : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let pick = rng() * total;
    for (let i = 0; i < pool.length; i++) {
      pick -= weights[i];
      if (pick <= 0) return linkSegment(pool[i]);
    }
    return linkSegment(pool[pool.length - 1]);
  }
  const link = graph.links.get(segment.id);
  if (!link) return undefined;
  const lane = graph.lanes.get(link.toLane);
  return lane ? laneSegment(lane) : undefined;
}

/** Moves the agent along its path and keeps pos/heading in sync. */
export function advance(agent: Agent, graph: WorldGraph, rng: () => number, dt: number): void {
  agent.s += agent.speed * dt;
  let guard = 0;
  while (agent.s > agent.segment.length && guard++ < 4) {
    const next = agent.next ?? chooseNext(graph, agent.segment, rng);
    if (!next) {
      agent.despawn = true;
      agent.s = agent.segment.length;
      break;
    }
    agent.s -= agent.segment.length;
    agent.segment = next;
    agent.next = chooseNext(graph, next, rng);
    agent.stoppedForSign = false;
    agent.waiting = 0;
  }
  const sample = samplePolyline(agent.segment.path, agent.s);
  const lateralRate = 1.6 * dt;
  agent.lateral += Math.max(-lateralRate, Math.min(lateralRate, agent.targetLateral - agent.lateral));
  agent.pos = add(sample.point, scale(rightNormal(sample.tangent), agent.lateral));
  agent.heading = headingOf(sample.tangent);
}

/** Distance from the agent to the end of its current segment. */
export const distanceToSegmentEnd = (agent: Agent): number => agent.segment.length - agent.s;

/** Where the agent will be after `seconds`, used for conflict estimates. */
export function predictPoint(agent: Agent, seconds: number): Vec2 {
  const s = Math.min(agent.segment.length, agent.s + agent.speed * seconds);
  return samplePolyline(agent.segment.path, s).point;
}

/** Curvature-limited speed, so AI cars slow down for bends and turns. */
export function curveSpeedLimit(segment: PathSegment, s: number): number {
  const path = segment.path;
  if (path.length < 3) return 99;
  const sample = samplePolyline(path, s);
  const ahead = samplePolyline(path, Math.min(segment.length, s + 8));
  const turn = Math.abs(angleDiff(headingOf(sample.tangent), headingOf(ahead.tangent)));
  if (turn < 0.05) return 99;
  const radius = 8 / Math.max(0.08, turn);
  return Math.sqrt(Math.max(1, radius) * 3.2);
}

/** Lateral distance between two agents measured across the first agent's heading. */
export function lateralGap(a: Agent, b: Agent): number {
  const delta = sub(b.pos, a.pos);
  const normal = rightNormal(norm({ x: Math.cos(a.heading), z: Math.sin(a.heading) }));
  return Math.abs(delta.x * normal.x + delta.z * normal.z) - (a.width + b.width) / 2;
}

/** Signed forward distance from `a` to `b` along a's heading. */
export function forwardGap(a: Agent, b: Vec2): number {
  const delta = sub(b, a.pos);
  return delta.x * Math.cos(a.heading) + delta.z * Math.sin(a.heading);
}
