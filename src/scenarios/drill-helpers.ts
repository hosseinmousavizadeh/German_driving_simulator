import { samplePolyline } from '../core/math';
import type { RoadUserKind, ViolationCode } from '../rules/types';
import type { Simulation } from '../sim/simulation';
import type { Lane } from '../world/types';

export function arrivingLane(sim: Simulation, roadId: string, junctionId: string, kind: 'CAR' | 'BIKE' | 'TRAM' = 'CAR'): Lane | undefined {
  const lanes = [...sim.world.graph.lanes.values()].filter(
    (l) => l.roadId === roadId && l.toJunction === junctionId && l.kind === kind,
  );
  return lanes.find((l) => l.rightmost) ?? lanes[0];
}

export function leavingLane(sim: Simulation, roadId: string, junctionId: string): Lane | undefined {
  const lanes = [...sim.world.graph.lanes.values()].filter(
    (l) => l.roadId === roadId && l.fromJunction === junctionId && l.kind === 'CAR',
  );
  return lanes.find((l) => l.rightmost) ?? lanes[0];
}

/** Puts the player on the approach, `distance` metres before the junction. */
export function placeEgo(sim: Simulation, roadId: string, junctionId: string, distance: number): boolean {
  const lane = arrivingLane(sim, roadId, junctionId);
  if (!lane) return false;
  const s = Math.max(1, lane.length - distance);
  const sample = samplePolyline(lane.path, s);
  sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
  return true;
}

/** Puts a road user on an approach, `distance` metres before the junction. */
export function spawnApproaching(
  sim: Simulation,
  roadId: string,
  junctionId: string,
  distance: number,
  kind: RoadUserKind = 'CAR',
  speedKmh?: number,
): void {
  const laneKind = kind === 'BIKE' ? 'BIKE' : kind === 'TRAM' ? 'TRAM' : 'CAR';
  const lane = arrivingLane(sim, roadId, junctionId, laneKind);
  if (!lane) return;
  const agent = sim.traffic.spawnOnLane(kind, lane.id, Math.max(0.5, lane.length - distance));
  if (agent && speedKmh !== undefined) {
    agent.speed = speedKmh / 3.6;
    agent.desiredSpeed = speedKmh / 3.6;
  }
}

export interface DrillOutcome {
  passed: boolean;
  message: string;
}

export interface Drill {
  id: string;
  title: string;
  /** German briefing shown before the drill starts. */
  briefing: string;
  rule: string;
  /** Violations that fail this drill. */
  watch: ViolationCode[];
  seconds: number;
  setup(sim: Simulation): void;
  /** Returns an outcome once the drill is over. */
  check(sim: Simulation, elapsed: number): DrillOutcome | null;
  /** Shown while driving. */
  hint?: string;
}

/** Standard junction drill: drive through the junction cleanly. */
export function junctionDrill(spec: {
  id: string;
  title: string;
  briefing: string;
  rule: string;
  junctionId: string;
  approachRoadId: string;
  startDistance?: number;
  watch: ViolationCode[];
  traffic?: { roadId: string; distance: number; kind?: RoadUserKind; speedKmh?: number }[];
  hint?: string;
  seconds?: number;
  successMessage?: string;
}): Drill {
  return {
    id: spec.id,
    title: spec.title,
    briefing: spec.briefing,
    rule: spec.rule,
    watch: spec.watch,
    seconds: spec.seconds ?? 75,
    hint: spec.hint,
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      placeEgo(sim, spec.approachRoadId, spec.junctionId, spec.startDistance ?? 55);
      for (const car of spec.traffic ?? []) {
        spawnApproaching(sim, car.roadId, spec.junctionId, car.distance, car.kind ?? 'CAR', car.speedKmh);
      }
    },
    check(sim: Simulation): DrillOutcome | null {
      const junction = sim.frame.junction;
      const passedThrough = junction?.id === spec.junctionId && junction.distance < -16;
      const left = !junction && sim.car.state.odometer > 40;
      if (passedThrough || left) {
        return { passed: true, message: spec.successMessage ?? 'Sauber gefahren. Vorfahrt und Beobachtung stimmten.' };
      }
      return null;
    },
  };
}
