import type { Vec2 } from '../core/math';
import type { BikeLaneSide, PrioritySign, Road, SpeedZone } from './types';

export interface RoadStyle {
  zone: SpeedZone;
  speedLimit?: number | null;
  lanes?: number;
  laneWidth?: number;
  bikeLane?: BikeLaneSide;
  tram?: boolean;
  parking?: boolean;
  sidewalk?: boolean;
  buildings?: boolean;
  property?: boolean;
  /** One-way streets: which direction keeps its lanes. */
  oneWay?: 'FORWARD' | 'BACKWARD';
}

export interface StreetSpec {
  id: string;
  name: string;
  /** Junction ids in geometric order along the street. */
  nodes: string[];
  style: RoadStyle;
  /** Per-segment overrides, keyed by `${nodeA}-${nodeB}`. */
  segments?: Record<string, Partial<RoadStyle>>;
}

export interface FreeRoadSpec {
  id: string;
  name: string;
  points: Vec2[];
  from: string;
  to: string;
  style: RoadStyle;
}

export function roadFrom(
  id: string,
  name: string,
  from: string,
  to: string,
  points: Vec2[],
  style: RoadStyle,
): Road {
  const lanes = style.lanes ?? 1;
  const oneWay = style.oneWay;
  return {
    id,
    name,
    from,
    to,
    points,
    lanesForward: oneWay === 'BACKWARD' ? 0 : lanes,
    lanesBackward: oneWay === 'FORWARD' ? 0 : lanes,
    laneWidth: style.laneWidth ?? 3.25,
    zone: style.zone,
    speedLimit: style.speedLimit ?? null,
    bikeLane: style.bikeLane ?? 'NONE',
    tram: style.tram ?? false,
    parking: style.parking ?? false,
    sidewalk: style.sidewalk ?? true,
    buildings: style.buildings ?? false,
    property: style.property ?? false,
    signAt: {},
  };
}

/**
 * Turns a street spec into one road per segment between consecutive junctions.
 * `positions` supplies the junction coordinates.
 */
export function streetRoads(spec: StreetSpec, positions: Map<string, Vec2>): Road[] {
  const roads: Road[] = [];
  for (let i = 0; i < spec.nodes.length - 1; i++) {
    const a = spec.nodes[i];
    const b = spec.nodes[i + 1];
    const pa = positions.get(a);
    const pb = positions.get(b);
    if (!pa || !pb) throw new Error(`street ${spec.id}: unknown junction ${!pa ? a : b}`);
    const override = spec.segments?.[`${a}-${b}`] ?? spec.segments?.[`${b}-${a}`] ?? {};
    roads.push(
      roadFrom(`${spec.id}@${a}-${b}`, spec.name, a, b, [pa, pb], { ...spec.style, ...override }),
    );
  }
  return roads;
}

/** Applies priority signs to the roads of a junction. */
export function setSigns(roads: Road[], junctionId: string, signs: Record<string, PrioritySign>): void {
  for (const [roadId, sign] of Object.entries(signs)) {
    const road = roads.find((r) => r.id === roadId);
    if (!road) throw new Error(`setSigns: unknown road ${roadId}`);
    road.signAt[junctionId] = sign;
  }
}

/** Ids of the roads meeting at a junction, in no particular order. */
export function roadsAt(roads: Road[], junctionId: string): Road[] {
  return roads.filter((r) => r.from === junctionId || r.to === junctionId);
}
