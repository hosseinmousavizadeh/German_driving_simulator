import { type Vec2, add, headingOf, rightNormal, samplePolyline, scale } from '../core/math';
import { totalWidth } from './cross-section';
import type { Lane, Road, SignInstance, SignKind, SpeedZone, WorldGraph } from './types';
import { ZONE_DEFAULT_LIMIT } from './types';

/** Places a sign at the right kerb, read by a driver travelling along `lane`. */
function signOnLane(
  graph: WorldGraph,
  lane: Lane,
  s: number,
  kind: SignKind,
  extra: Partial<SignInstance> = {},
  lateralExtra = 0,
): SignInstance | undefined {
  const road = graph.roads.get(lane.roadId);
  if (!road) return undefined;
  const sample = samplePolyline(lane.path, Math.max(0.5, Math.min(s, lane.length - 0.5)));
  const kerb = totalWidth(road) / 2 - 0.7;
  const lateral = kerb - lane.offset * lane.dir + lateralExtra;
  const pos: Vec2 = add(sample.point, scale(rightNormal(sample.tangent), lateral));
  return { kind, pos, heading: headingOf(sample.tangent), ...extra };
}

const ZONE_START: Partial<Record<SpeedZone, SignKind>> = {
  TEMPO30: 'Z274_1_ZONE30_START',
  LIVING_STREET: 'Z325_1_LIVING_STREET_START',
  INNERORTS: 'Z310_TOWN_START',
  AUSSERORTS: 'Z311_TOWN_END',
  AUTOBAHN: 'Z330_AUTOBAHN',
  BICYCLE_ROAD: 'Z244_1_BICYCLE_ROAD',
};

const ZONE_END: Partial<Record<SpeedZone, SignKind>> = {
  TEMPO30: 'Z274_2_ZONE30_END',
  LIVING_STREET: 'Z325_2_LIVING_STREET_END',
};

function prioritySignKind(sign: string): SignKind | undefined {
  switch (sign) {
    case 'PRIORITY':
      return 'Z306_PRIORITY_ROAD';
    case 'PRIORITY_AT_JUNCTION':
      return 'Z301_PRIORITY_AT_JUNCTION';
    case 'GIVE_WAY':
      return 'Z205_GIVE_WAY';
    case 'STOP':
      return 'Z206_STOP';
    default:
      return undefined;
  }
}

function arrivingLane(graph: WorldGraph, roadId: string, junctionId: string): Lane | undefined {
  const lanes = [...graph.lanes.values()].filter(
    (l) => l.roadId === roadId && l.toJunction === junctionId && l.kind === 'CAR',
  );
  return lanes.find((l) => l.rightmost) ?? lanes[0];
}

function leavingLane(graph: WorldGraph, roadId: string, junctionId: string): Lane | undefined {
  const lanes = [...graph.lanes.values()].filter(
    (l) => l.roadId === roadId && l.fromJunction === junctionId && l.kind === 'CAR',
  );
  return lanes.find((l) => l.rightmost) ?? lanes[0];
}

/** Derives the whole sign inventory from the graph, so signs can never contradict the rules. */
export function generateSigns(graph: WorldGraph): SignInstance[] {
  const out: SignInstance[] = [];
  const push = (sign: SignInstance | undefined): void => {
    if (sign) out.push(sign);
  };

  for (const junction of graph.junctions.values()) {
    for (const approach of junction.approaches) {
      if (!approach.canArrive) continue;
      const lane = arrivingLane(graph, approach.roadId, junction.id);
      if (!lane) continue;
      const nearJunction = lane.length - 2.2;

      if (junction.control === 'ROUNDABOUT') {
        push(signOnLane(graph, lane, nearJunction, 'Z205_GIVE_WAY'));
        push(signOnLane(graph, lane, nearJunction - 0.1, 'Z215_ROUNDABOUT', {}, 0));
      } else if (junction.control === 'TRAFFIC_LIGHT') {
        if (approach.greenArrowSign) push(signOnLane(graph, lane, nearJunction, 'Z720_GREEN_ARROW', { onPole: true }));
      } else if (junction.control === 'EXIT_FROM_PROPERTY') {
        const kind = prioritySignKind(approach.sign);
        if (kind === 'Z306_PRIORITY_ROAD') push(signOnLane(graph, lane, nearJunction, kind));
      } else if (junction.control !== 'LINK') {
        const kind = prioritySignKind(approach.sign);
        if (kind) {
          push(
            signOnLane(graph, lane, nearJunction, kind, {
              value: approach.bentPriorityTo ? 1 : undefined,
            }),
          );
          if (approach.bentPriorityTo && kind === 'Z306_PRIORITY_ROAD') {
            push(signOnLane(graph, lane, nearJunction - 0.2, 'Z1002_BENT_PRIORITY', { onPole: true }));
          }
        }
        if (junction.control === 'RIGHT_BEFORE_LEFT' && approach.zone !== 'TEMPO30') {
          push(signOnLane(graph, lane, Math.max(2, nearJunction - 22), 'Z102_RIGHT_BEFORE_LEFT'));
        }
      }
    }
  }

  // Zone transitions: compare each lane with the lanes feeding into it.
  for (const lane of graph.lanes.values()) {
    if (lane.kind !== 'CAR') continue;
    const feeders = graph.inLinks.get(lane.id) ?? [];
    const sources = feeders.map((link) => graph.lanes.get(link.fromLane)).filter((l): l is Lane => !!l);
    if (sources.length === 0) continue;
    const differing = sources.filter((src) => src.zone !== lane.zone);
    if (differing.length !== sources.length || differing.length === 0) continue;
    const previousZone = differing[0].zone;
    const start = ZONE_START[lane.zone];
    const end = ZONE_END[previousZone];
    if (end && lane.zone !== previousZone) push(signOnLane(graph, lane, 7, end));
    if (start) {
      const text = lane.zone === 'INNERORTS' ? 'Berlin-Neukölln' : undefined;
      push(signOnLane(graph, lane, 10, start, { value: ZONE_DEFAULT_LIMIT[lane.zone], text }));
    }
    const road = graph.roads.get(lane.roadId);
    if (road && road.speedLimit !== null && road.speedLimit !== ZONE_DEFAULT_LIMIT[road.zone]) {
      push(signOnLane(graph, lane, 14, 'Z274_SPEED_LIMIT', { value: road.speedLimit }));
    }
  }

  // One-way streets: Zeichen 220 where you may enter, Zeichen 267 where you may not.
  for (const road of graph.roads.values()) {
    if (road.property) continue;
    const oneWay = road.lanesForward === 0 || road.lanesBackward === 0;
    if (!oneWay || road.zone === 'AUTOBAHN') continue;
    const entryJunction = road.lanesForward === 0 ? road.to : road.from;
    const blockedJunction = road.lanesForward === 0 ? road.from : road.to;
    const inLane = leavingLane(graph, road.id, entryJunction);
    if (inLane) push(signOnLane(graph, inLane, 6, 'Z220_ONE_WAY'));
    const outLane = arrivingLane(graph, road.id, blockedJunction);
    if (outLane) {
      const sample = samplePolyline(outLane.path, outLane.length - 3);
      out.push({
        kind: 'Z267_NO_ENTRY',
        pos: add(sample.point, scale(rightNormal(sample.tangent), -3.2)),
        heading: headingOf(sample.tangent) + Math.PI,
      });
    }
  }

  // Features: zebra warning signs, level crossing, bus stop.
  for (const feature of graph.features) {
    const road = graph.roads.get(feature.roadId);
    if (!road) continue;
    const lanes = [...graph.lanes.values()].filter((l) => l.roadId === road.id && l.kind === 'CAR');
    for (const lane of lanes) {
      const s = lane.dir === 1 ? feature.s : lane.length - feature.s;
      if (feature.kind === 'ZEBRA') push(signOnLane(graph, lane, s, 'Z350_ZEBRA_WARNING'));
      if (feature.kind === 'LEVEL_CROSSING') {
        push(signOnLane(graph, lane, Math.max(2, s - 8), 'Z201_ANDREASKREUZ'));
        push(signOnLane(graph, lane, Math.max(2, s - 90), 'Z151_LEVEL_CROSSING_WARNING'));
      }
      if (feature.kind === 'BUS_STOP' && lane.rightmost && lane.dir === 1) {
        push(signOnLane(graph, lane, s, 'Z224_BUS_STOP'));
      }
    }
  }

  // Bike path signs at the start of every street with a cycle lane.
  for (const lane of graph.lanes.values()) {
    if (lane.kind !== 'BIKE') continue;
    if (lane.length < 40) continue;
    push(signOnLane(graph, lane, 12, 'Z237_BICYCLE_PATH', {}, -0.4));
  }

  return out;
}

export function describeSpeedLimit(road: Road): number {
  return road.speedLimit ?? ZONE_DEFAULT_LIMIT[road.zone];
}
