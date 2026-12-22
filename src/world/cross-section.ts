import type { Road, LaneKind } from './types';

export const BIKE_LANE_WIDTH = 1.6;
export const PARKING_WIDTH = 2.3;
export const TRAM_LANE_WIDTH = 3.0;
export const SIDEWALK_WIDTH = 2.6;

export interface Slot {
  kind: LaneKind | 'SIDEWALK';
  /** +1 = the road's forward direction, -1 = backward. */
  dir: 1 | -1;
  /** Lane index within its direction (0 = next to the centre of the carriageway). */
  index: number;
  width: number;
  /** Offset from the road centre line in the forward frame; right of forward is positive. */
  offset: number;
}

/**
 * Builds the cross-section of a road from the forward-left kerb to the forward-right kerb
 * and centres it on the road's polyline, so geometry and lanes always agree.
 */
export function crossSection(road: Road): Slot[] {
  const entries: Omit<Slot, 'offset'>[] = [];
  const back = road.lanesBackward;
  const fwd = road.lanesForward;
  const bikeBack = road.bikeLane === 'BOTH' && back > 0;
  const bikeFwd = road.bikeLane === 'RIGHT' || road.bikeLane === 'BOTH';

  if (road.sidewalk) entries.push({ kind: 'SIDEWALK', dir: -1, index: 0, width: SIDEWALK_WIDTH });
  if (road.parking && back > 0) entries.push({ kind: 'PARKING', dir: -1, index: 0, width: PARKING_WIDTH });
  if (bikeBack) entries.push({ kind: 'BIKE', dir: -1, index: 0, width: BIKE_LANE_WIDTH });
  for (let i = back - 1; i >= 0; i--) entries.push({ kind: 'CAR', dir: -1, index: i, width: road.laneWidth });
  if (road.tram) {
    entries.push({ kind: 'TRAM', dir: -1, index: 0, width: TRAM_LANE_WIDTH });
    entries.push({ kind: 'TRAM', dir: 1, index: 0, width: TRAM_LANE_WIDTH });
  }
  for (let i = 0; i < fwd; i++) entries.push({ kind: 'CAR', dir: 1, index: i, width: road.laneWidth });
  if (bikeFwd) entries.push({ kind: 'BIKE', dir: 1, index: 0, width: BIKE_LANE_WIDTH });
  if (road.parking && fwd > 0) entries.push({ kind: 'PARKING', dir: 1, index: 0, width: PARKING_WIDTH });
  if (road.sidewalk) entries.push({ kind: 'SIDEWALK', dir: 1, index: 0, width: SIDEWALK_WIDTH });

  const total = entries.reduce((sum, e) => sum + e.width, 0);
  let cursor = -total / 2;
  return entries.map((e) => {
    const offset = cursor + e.width / 2;
    cursor += e.width;
    return { ...e, offset };
  });
}

/** Width of the drivable carriageway (car + tram + bike lanes), without parking or pavement. */
export function carriagewayWidth(road: Road): number {
  return crossSection(road)
    .filter((s) => s.kind === 'CAR' || s.kind === 'TRAM' || s.kind === 'BIKE')
    .reduce((sum, s) => sum + s.width, 0);
}

/** Full built width including pavements, used for the ground/kerb meshes. */
export function totalWidth(road: Road): number {
  return crossSection(road).reduce((sum, s) => sum + s.width, 0);
}

/** Offset of the centre of the carriageway (0 for symmetric two-way streets). */
export function carriagewayCentre(road: Road): number {
  const slots = crossSection(road).filter((s) => s.kind === 'CAR' || s.kind === 'TRAM' || s.kind === 'BIKE');
  if (slots.length === 0) return 0;
  const min = Math.min(...slots.map((s) => s.offset - s.width / 2));
  const max = Math.max(...slots.map((s) => s.offset + s.width / 2));
  return (min + max) / 2;
}
