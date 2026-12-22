import {
  type Vec2,
  add,
  angleDiff,
  dirOf,
  dist,
  headingOf,
  norm,
  polylineLength,
  scale,
  sub,
} from '../core/math';
import { crossSection, carriagewayWidth } from './cross-section';
import { arcPoints, bezier, offsetPolyline, trimPolyline } from './polyline';
import {
  type Approach,
  type Feature,
  type Junction,
  type Lane,
  type LaneLink,
  type Manoeuvre,
  type Road,
  type SignInstance,
  type WorldGraph,
  ZONE_DEFAULT_LIMIT,
} from './types';

export interface JunctionDef extends Omit<Junction, 'approaches' | 'radius' | 'oppositeLeftTurn'> {
  radius?: number;
  oppositeLeftTurn?: 'VOREINANDER' | 'HINTEREINANDER';
  /** Abknickende Vorfahrt: the priority road enters from `from` and bends into `to`. */
  bentPriority?: { from: string; to: string };
}

export interface MapDefinition {
  seed: number;
  junctions: JunctionDef[];
  roads: Road[];
  features: Feature[];
  signs?: SignInstance[];
  tramRoadIds?: string[];
  busRoadIds?: string[];
  /** Per-junction, per-road approach tweaks (Grünpfeil, zebra crossings, ...). */
  approachOverrides?: Record<string, Record<string, Partial<Approach>>>;
}

const MIN_LINK_RADIUS = 1.5;

function junctionRadius(def: JunctionDef, roads: Road[]): number {
  if (def.radius !== undefined) return def.radius;
  const touching = roads.filter((r) => r.from === def.id || r.to === def.id);
  if (def.control === 'LINK') return MIN_LINK_RADIUS;
  if (touching.length === 0) return 4;
  const widest = Math.max(...touching.map((r) => carriagewayWidth(r)));
  return widest / 2 + 1.5;
}

/** Heading a driver has while arriving at `junctionId` along `road`, plus the kerb-line point. */
function approachGeometry(road: Road, junctionId: string, radius: number): { heading: number; pos: Vec2 } {
  const pts = road.points;
  if (road.to === junctionId) {
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const dir = norm(sub(b, a));
    return { heading: headingOf(dir), pos: add(b, scale(dir, -radius)) };
  }
  const a = pts[1];
  const b = pts[0];
  const dir = norm(sub(b, a));
  return { heading: headingOf(dir), pos: add(b, scale(dir, -radius)) };
}

export function classifyManoeuvre(headingIn: number, headingOut: number): Manoeuvre {
  const diff = angleDiff(headingIn, headingOut);
  const deg = (diff * 180) / Math.PI;
  if (Math.abs(deg) <= 38) return 'STRAIGHT';
  if (Math.abs(deg) >= 150) return 'U_TURN';
  return deg > 0 ? 'RIGHT' : 'LEFT';
}

function laneSpeedLimit(road: Road): number {
  return road.speedLimit ?? ZONE_DEFAULT_LIMIT[road.zone];
}

function buildLanes(road: Road, junctions: Map<string, Junction>): Lane[] {
  const from = junctions.get(road.from);
  const to = junctions.get(road.to);
  if (!from || !to) return [];
  const lanes: Lane[] = [];
  for (const slot of crossSection(road)) {
    if (slot.kind === 'SIDEWALK') continue;
    const forwardPath = trimPolyline(offsetPolyline(road.points, slot.offset), from.radius, to.radius);
    const path = slot.dir === 1 ? forwardPath : [...forwardPath].reverse();
    const lanesInDir = slot.dir === 1 ? road.lanesForward : road.lanesBackward;
    lanes.push({
      id: `${road.id}:${slot.dir === 1 ? 'f' : 'b'}:${slot.kind.toLowerCase()}${slot.index}`,
      roadId: road.id,
      dir: slot.dir,
      index: slot.index,
      kind: slot.kind,
      offset: slot.offset,
      width: slot.width,
      path,
      length: polylineLength(path),
      fromJunction: slot.dir === 1 ? road.from : road.to,
      toJunction: slot.dir === 1 ? road.to : road.from,
      speedLimit: laneSpeedLimit(road),
      zone: road.zone,
      rightmost: slot.kind === 'CAR' && slot.index === lanesInDir - 1,
      oneWay: road.lanesForward === 0 || road.lanesBackward === 0,
    });
  }
  return lanes;
}

function tangentAt(path: Vec2[], end: 'start' | 'end'): Vec2 {
  return end === 'end'
    ? norm(sub(path[path.length - 1], path[path.length - 2]))
    : norm(sub(path[1], path[0]));
}

function connectorPath(
  junction: Junction,
  inLane: Lane,
  outLane: Lane,
  manoeuvre: Manoeuvre,
): Vec2[] {
  const p0 = inLane.path[inLane.path.length - 1];
  const p1 = outLane.path[0];
  const t0 = tangentAt(inLane.path, 'end');
  const t1 = tangentAt(outLane.path, 'start');
  if (junction.control === 'ROUNDABOUT') {
    const ringRadius = (junction.islandRadius ?? junction.radius * 0.55) + inLane.width / 2 + 0.6;
    const a0 = Math.atan2(p0.z - junction.pos.z, p0.x - junction.pos.x);
    let a1 = Math.atan2(p1.z - junction.pos.z, p1.x - junction.pos.x);
    // Right-hand traffic circulates anticlockwise on the map, i.e. with decreasing angle here.
    while (a1 > a0 - 0.15) a1 -= Math.PI * 2;
    const ring = arcPoints(junction.pos, ringRadius, a0, a1, Math.max(4, Math.round(Math.abs(a1 - a0) * 6)));
    const entry = bezier(p0, add(p0, scale(t0, 3)), add(ring[0], scale(t0, -2)), ring[0], 5);
    const exit = bezier(ring[ring.length - 1], add(ring[ring.length - 1], scale(t1, 2)), add(p1, scale(t1, -3)), p1, 5);
    return [...entry, ...ring.slice(1), ...exit.slice(1)];
  }
  const d = dist(p0, p1);
  const strength = manoeuvre === 'STRAIGHT' ? d * 0.34 : d * 0.52;
  return bezier(p0, add(p0, scale(t0, strength)), add(p1, scale(t1, -strength)), p1, manoeuvre === 'STRAIGHT' ? 4 : 12);
}

/** Picks the lane a manoeuvre should end in (RULES.md §4.6: turn into the correct lane). */
function pickTargetLane(candidates: Lane[], manoeuvre: Manoeuvre, inLane: Lane): Lane | undefined {
  if (candidates.length === 0) return undefined;
  if (manoeuvre === 'RIGHT') return candidates.find((l) => l.rightmost) ?? candidates[candidates.length - 1];
  if (manoeuvre === 'LEFT') return candidates.find((l) => l.index === 0) ?? candidates[0];
  return candidates.find((l) => l.index === inLane.index) ?? candidates[candidates.length - 1];
}

function mayUseLaneFor(inLane: Lane, manoeuvre: Manoeuvre, lanesInDir: number): boolean {
  if (inLane.kind !== 'CAR' || lanesInDir <= 1) return true;
  if (manoeuvre === 'RIGHT') return inLane.rightmost;
  if (manoeuvre === 'LEFT' || manoeuvre === 'U_TURN') return inLane.index === 0;
  return true;
}

function buildLinks(
  junction: Junction,
  lanes: Lane[],
  roads: Map<string, Road>,
): LaneLink[] {
  const incoming = lanes.filter((l) => l.toJunction === junction.id && l.kind !== 'PARKING');
  const outgoing = lanes.filter((l) => l.fromJunction === junction.id && l.kind !== 'PARKING');
  const links: LaneLink[] = [];
  for (const inLane of incoming) {
    const inRoad = roads.get(inLane.roadId);
    if (!inRoad) continue;
    const lanesInDir = inLane.dir === 1 ? inRoad.lanesForward : inRoad.lanesBackward;
    const headingIn = headingOf(tangentAt(inLane.path, 'end'));
    const byRoad = new Map<string, Lane[]>();
    for (const out of outgoing) {
      if (out.roadId === inLane.roadId) continue;
      const list = byRoad.get(out.roadId) ?? [];
      list.push(out);
      byRoad.set(out.roadId, list);
    }
    for (const [roadId, group] of byRoad) {
      const headingOut = headingOf(tangentAt(group[0].path, 'start'));
      const manoeuvre = classifyManoeuvre(headingIn, headingOut);
      if (manoeuvre === 'U_TURN' && junction.control !== 'ROUNDABOUT') continue;
      if (!mayUseLaneFor(inLane, manoeuvre, lanesInDir)) continue;
      let candidates = group.filter((l) => l.kind === inLane.kind);
      if (inLane.kind === 'BIKE' && candidates.length === 0) candidates = group.filter((l) => l.kind === 'CAR');
      if (inLane.kind === 'TRAM' && candidates.length === 0) continue;
      if (inLane.kind === 'CAR') candidates = candidates.filter((l) => l.kind === 'CAR');
      const target = pickTargetLane(candidates, manoeuvre, inLane);
      if (!target) continue;
      const path = connectorPath(junction, inLane, target, manoeuvre);
      links.push({
        id: `${inLane.id}->${target.id}`,
        junctionId: junction.id,
        fromLane: inLane.id,
        toLane: target.id,
        manoeuvre,
        path,
        length: polylineLength(path),
        fromApproach: inLane.roadId,
        toApproach: roadId,
      });
    }
  }
  return links;
}

function buildApproaches(
  def: JunctionDef,
  radius: number,
  roads: Road[],
  lanes: Lane[],
  overrides: Record<string, Partial<Approach>> = {},
): Approach[] {
  const touching = roads.filter((r) => r.from === def.id || r.to === def.id);
  return touching.map((road) => {
    const geo = approachGeometry(road, def.id, radius);
    const arriving = lanes.some((l) => l.roadId === road.id && l.toJunction === def.id && l.kind === 'CAR');
    const departing = lanes.some((l) => l.roadId === road.id && l.fromJunction === def.id && l.kind === 'CAR');
    const bent = def.bentPriority;
    const sign = road.signAt[def.id] ?? 'NONE';
    const approach: Approach = {
      id: road.id,
      roadId: road.id,
      roadName: road.name,
      heading: geo.heading,
      pos: geo.pos,
      sign,
      hasBikeLane: road.bikeLane !== 'NONE',
      fromProperty: road.property === true || road.zone === 'LIVING_STREET',
      zone: road.zone,
      zebra: false,
      greenArrowSign: false,
      noEntry: !departing,
      tram: road.tram,
      stopLineDistance: radius + 1.2,
      canArrive: arriving,
      canDepart: departing,
    };
    if (bent && bent.from === road.id) approach.bentPriorityTo = bent.to;
    if (bent && bent.to === road.id) approach.bentPriorityTo = bent.from;
    return { ...approach, ...(overrides[road.id] ?? {}) };
  });
}

export function buildGraph(def: MapDefinition): WorldGraph {
  const roads = new Map(def.roads.map((r) => [r.id, r]));
  const junctions = new Map<string, Junction>();
  for (const jd of def.junctions) {
    const radius = junctionRadius(jd, def.roads);
    junctions.set(jd.id, {
      ...jd,
      radius,
      oppositeLeftTurn: jd.oppositeLeftTurn ?? 'VOREINANDER',
      approaches: [],
    });
  }

  const lanes = new Map<string, Lane>();
  for (const road of def.roads) for (const lane of buildLanes(road, junctions)) lanes.set(lane.id, lane);
  const laneList = [...lanes.values()];

  for (const jd of def.junctions) {
    const junction = junctions.get(jd.id);
    if (!junction) continue;
    junction.approaches = buildApproaches(
      jd,
      junction.radius,
      def.roads,
      laneList,
      def.approachOverrides?.[jd.id] ?? {},
    );
  }

  const links = new Map<string, LaneLink>();
  const outLinks = new Map<string, LaneLink[]>();
  const inLinks = new Map<string, LaneLink[]>();
  for (const junction of junctions.values()) {
    for (const link of buildLinks(junction, laneList, roads)) {
      links.set(link.id, link);
      const o = outLinks.get(link.fromLane) ?? [];
      o.push(link);
      outLinks.set(link.fromLane, o);
      const i = inLinks.get(link.toLane) ?? [];
      i.push(link);
      inLinks.set(link.toLane, i);
    }
  }

  const xs = def.roads.flatMap((r) => r.points.map((p) => p.x));
  const zs = def.roads.flatMap((r) => r.points.map((p) => p.z));
  const tramRoute = (def.tramRoadIds ?? []).flatMap((id) =>
    laneList.filter((l) => l.roadId === id && l.kind === 'TRAM' && l.dir === 1).map((l) => l.id),
  );
  const busRoute = (def.busRoadIds ?? []).flatMap((id) =>
    laneList.filter((l) => l.roadId === id && l.kind === 'CAR' && l.dir === 1 && l.rightmost).map((l) => l.id),
  );

  return {
    seed: def.seed,
    junctions,
    roads,
    lanes,
    links,
    outLinks,
    inLinks,
    signs: def.signs ? [...def.signs] : [],
    features: def.features,
    tramRoute,
    busRoute,
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) },
  };
}

/** Direction a lane points in at its end, used by agents and the renderer. */
export function laneEndHeading(lane: Lane): number {
  return headingOf(tangentAt(lane.path, 'end'));
}

export function laneStartHeading(lane: Lane): number {
  return headingOf(tangentAt(lane.path, 'start'));
}

export function approachOf(junction: Junction, roadId: string): Approach | undefined {
  return junction.approaches.find((a) => a.id === roadId);
}

/** Resolves which junction approach a given heading corresponds to (used by the rules engine). */
export function approachFromHeading(junction: Junction, heading: number): Approach | undefined {
  let best: Approach | undefined;
  let bestDiff = Infinity;
  for (const a of junction.approaches) {
    const diff = Math.abs(angleDiff(a.heading, heading));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = a;
    }
  }
  return bestDiff < Math.PI / 3 ? best : undefined;
}

export const forwardPoint = (pos: Vec2, heading: number, metres: number): Vec2 =>
  add(pos, scale(dirOf(heading), metres));
