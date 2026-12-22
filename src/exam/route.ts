import { makeRng } from '../core/math';
import type { Manoeuvre, WorldGraph } from '../world/types';

export interface RouteStep {
  laneId: string;
  linkId: string;
  junctionId: string;
  manoeuvre: Manoeuvre;
  /** Name of the street the step turns into. */
  intoRoadName: string;
  fromRoadName: string;
}

export interface RouteOptions {
  /** Keep the route inside the city (no Landstraße / Autobahn). */
  cityOnly?: boolean;
  /** Number of steps to plan ahead. */
  lookahead?: number;
}

const OUT_OF_TOWN = ['land_', 'ab_', 'ramp_', 'exit_south', 'enter_city'];

function isOutOfTown(roadId: string): boolean {
  return OUT_OF_TOWN.some((prefix) => roadId.startsWith(prefix));
}

/**
 * Plans a driveable route lane by lane and keeps it in sync with where the car
 * actually is, so the examiner can give instructions in good time (RULES.md §7).
 */
export class RouteGuide {
  private plan: RouteStep[] = [];
  private rng: () => number;
  private visited = new Map<string, number>();
  deviations = 0;

  constructor(private graph: WorldGraph, seed: number, private options: RouteOptions = {}) {
    this.rng = makeRng(seed ^ 0x3c6ef372);
  }

  get steps(): RouteStep[] {
    return this.plan;
  }

  /** Rebuilds the plan starting from the given lane. */
  planFrom(laneId: string): void {
    this.plan = [];
    let currentLane = laneId;
    const lookahead = this.options.lookahead ?? 7;
    for (let i = 0; i < lookahead; i++) {
      const step = this.pickStep(currentLane);
      if (!step) break;
      this.plan.push(step);
      const link = this.graph.links.get(step.linkId);
      if (!link) break;
      currentLane = link.toLane;
    }
  }

  private pickStep(laneId: string): RouteStep | undefined {
    const lane = this.graph.lanes.get(laneId);
    if (!lane) return undefined;
    const links = (this.graph.outLinks.get(laneId) ?? []).filter((link) => {
      const target = this.graph.lanes.get(link.toLane);
      if (!target || target.kind !== 'CAR') return false;
      const road = this.graph.roads.get(target.roadId);
      if (!road || road.property) return false;
      if (this.options.cityOnly && isOutOfTown(road.id)) return false;
      if (link.manoeuvre === 'U_TURN') return false;
      return true;
    });
    if (links.length === 0) return undefined;
    const weights = links.map((link) => {
      const target = this.graph.lanes.get(link.toLane);
      const seen = this.visited.get(target?.roadId ?? '') ?? 0;
      const variety = 1 / (1 + seen * 1.6);
      const turn = link.manoeuvre === 'STRAIGHT' ? 1 : 1.5;
      return variety * turn;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let pick = this.rng() * total;
    let chosen = links[links.length - 1];
    for (let i = 0; i < links.length; i++) {
      pick -= weights[i];
      if (pick <= 0) {
        chosen = links[i];
        break;
      }
    }
    const target = this.graph.lanes.get(chosen.toLane);
    const intoRoad = target ? this.graph.roads.get(target.roadId) : undefined;
    const fromRoad = this.graph.roads.get(lane.roadId);
    this.visited.set(target?.roadId ?? '', (this.visited.get(target?.roadId ?? '') ?? 0) + 1);
    return {
      laneId,
      linkId: chosen.id,
      junctionId: chosen.junctionId,
      manoeuvre: chosen.manoeuvre,
      intoRoadName: intoRoad?.name ?? '',
      fromRoadName: fromRoad?.name ?? '',
    };
  }

  /**
   * Keeps the plan aligned with the car. Returns the step the car is driving towards,
   * or undefined if the route had to be rebuilt this frame.
   */
  update(laneId: string | undefined): RouteStep | undefined {
    if (!laneId) return this.plan[0];
    if (this.plan.length === 0) {
      this.planFrom(laneId);
      return this.plan[0];
    }
    const index = this.plan.findIndex((step) => step.laneId === laneId);
    if (index === -1) {
      // The learner went another way: re-plan from here (not a fault by itself).
      this.deviations += 1;
      this.planFrom(laneId);
      return this.plan[0];
    }
    if (index > 0) {
      this.plan.splice(0, index);
      while (this.plan.length < (this.options.lookahead ?? 7)) {
        const last = this.plan[this.plan.length - 1];
        const link = last ? this.graph.links.get(last.linkId) : undefined;
        if (!link) break;
        const step = this.pickStep(link.toLane);
        if (!step) break;
        this.plan.push(step);
      }
    }
    return this.plan[0];
  }

  /** The manoeuvre after the next one, for "an der übernächsten Möglichkeit". */
  get following(): RouteStep | undefined {
    return this.plan[1];
  }
}
