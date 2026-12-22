import { type Vec2, angleDiff, dirOf, dist, dot, sub } from '../core/math';
import type { Manoeuvre } from './types';
import type { IndicatorState } from '../rules/types';
import type { LaneHit, LaneIndex } from './lane-index';
import type { Approach, Junction, Lane, Road, SpeedZone, WorldGraph } from './types';

export interface JunctionContext {
  junction: Junction;
  approach: Approach;
  /** Metres to the stop line; negative once the car is past it. */
  distance: number;
  inside: boolean;
  manoeuvre: Manoeuvre;
  /** The link the car is most likely taking. */
  linkId?: string;
}

export interface EgoLocation {
  lane?: Lane;
  s: number;
  /** Signed metres from the lane centre, positive = left of the lane. */
  lateralOffset: number;
  wrongWay: boolean;
  road?: Road;
  zone: SpeedZone;
  speedLimit: number;
  onTramTrack: boolean;
  onLeftLane: boolean;
  junction?: JunctionContext;
  /** Distance to the end of the current lane. */
  distanceToLaneEnd: number;
}

const FORWARD_TOLERANCE = (70 * Math.PI) / 180;

export class Localiser {
  /** Sticky junction context, so the car keeps its approach while inside the junction. */
  private current: { junctionId: string; approachId: string } | null = null;
  private manoeuvreLocked: Manoeuvre | null = null;

  constructor(private graph: WorldGraph, private index: LaneIndex) {}

  reset(): void {
    this.current = null;
    this.manoeuvreLocked = null;
  }

  locate(pos: Vec2, heading: number, indicator: IndicatorState): EgoLocation {
    const candidates = this.index.candidates(pos, 22);
    const drivable = candidates.filter((c) => c.lane.kind === 'CAR' || c.lane.kind === 'TRAM');
    const sameDirection = drivable.filter((c) => Math.abs(angleDiff(c.heading, heading)) < FORWARD_TOLERANCE);
    const best = pickLane(sameDirection);
    const opposite = drivable.find((c) => Math.abs(angleDiff(c.heading, heading)) > Math.PI - FORWARD_TOLERANCE);

    const lane = best?.lane;
    const road = lane ? this.graph.roads.get(lane.roadId) : undefined;
    const zone: SpeedZone = lane?.zone ?? 'INNERORTS';
    const wrongWay =
      !!opposite &&
      opposite.distance < 3.4 &&
      (!best || best.distance > opposite.distance + 2.5) &&
      opposite.lane.kind === 'CAR';

    const location: EgoLocation = {
      lane,
      s: best?.s ?? 0,
      lateralOffset: best ? best.side : 0,
      wrongWay,
      road,
      zone,
      speedLimit: lane?.speedLimit ?? 50,
      onTramTrack: candidates.some((c) => c.lane.kind === 'TRAM' && c.distance < 1.6),
      onLeftLane: !!lane && lane.kind === 'CAR' && !lane.rightmost,
      distanceToLaneEnd: best ? best.lane.length - best.s : Infinity,
    };

    location.junction = this.resolveJunction(pos, heading, indicator, best);
    return location;
  }

  private resolveJunction(
    pos: Vec2,
    heading: number,
    indicator: IndicatorState,
    best: LaneHit | undefined,
  ): JunctionContext | undefined {
    let junction: Junction | undefined;
    let approach: Approach | undefined;

    if (this.current) {
      junction = this.graph.junctions.get(this.current.junctionId);
      approach = junction?.approaches.find((a) => a.id === this.current?.approachId);
    }

    // Pick the junction the current lane runs into.
    if (best) {
      const target = this.graph.junctions.get(best.lane.toJunction);
      const laneApproach = target?.approaches.find((a) => a.id === best.lane.roadId);
      const remaining = best.lane.length - best.s;
      const isNew = target && (!junction || junction.id !== target.id);
      if (target && laneApproach && target.control !== 'LINK' && remaining < 150 && isNew) {
        junction = target;
        approach = laneApproach;
        this.current = { junctionId: target.id, approachId: laneApproach.id };
        this.manoeuvreLocked = null;
      }
    }

    if (!junction || !approach) return undefined;

    const toCar = sub(pos, junction.pos);
    const along = dot(toCar, dirOf(approach.heading));
    const distance = -(junction.radius + 1.2) - along;
    const inside = dist(pos, junction.pos) < junction.radius + 2.5;

    // Once well past the junction, forget it and wait for the next one.
    if (distance < -(junction.radius * 2 + 14)) {
      this.current = null;
      this.manoeuvreLocked = null;
      return undefined;
    }

    const manoeuvre = this.predictManoeuvre(approach, heading, indicator, distance, best);
    const result: JunctionContext = { junction, approach, distance, inside, manoeuvre };
    const link = this.linkFor(best?.lane, junction, manoeuvre);
    if (link) result.linkId = link;
    return result;
  }

  private predictManoeuvre(
    approach: Approach,
    heading: number,
    indicator: IndicatorState,
    distance: number,
    best: LaneHit | undefined,
  ): Manoeuvre {
    // Inside the junction the geometry tells the truth and overrides the indicator.
    const turned = angleDiff(approach.heading, heading);
    if (distance < 2 && Math.abs(turned) > 0.42) {
      this.manoeuvreLocked = turned > 0 ? 'RIGHT' : 'LEFT';
    }
    if (this.manoeuvreLocked) return this.manoeuvreLocked;
    if (indicator === 'LEFT' || indicator === 'RIGHT') {
      const wanted: Manoeuvre = indicator === 'LEFT' ? 'LEFT' : 'RIGHT';
      if (!best) return wanted;
      const links = this.graph.outLinks.get(best.lane.id) ?? [];
      if (links.some((l) => l.manoeuvre === wanted)) return wanted;
    }
    return 'STRAIGHT';
  }

  private linkFor(lane: Lane | undefined, junction: Junction, manoeuvre: Manoeuvre): string | undefined {
    if (!lane) return undefined;
    const links = this.graph.outLinks.get(lane.id) ?? [];
    const match = links.find((l) => l.junctionId === junction.id && l.manoeuvre === manoeuvre);
    return match?.id ?? links.find((l) => l.junctionId === junction.id)?.id;
  }
}

function pickLane(hits: LaneHit[]): LaneHit | undefined {
  if (hits.length === 0) return undefined;
  const cars = hits.filter((h) => h.lane.kind === 'CAR');
  const pool = cars.length > 0 ? cars : hits;
  return pool.reduce((best, hit) => (hit.distance < best.distance ? hit : best), pool[0]);
}
