import { type Vec2, clamp, dirOf, dist, dot, makeRng, ms, rightNormal, samplePolyline, sub } from '../core/math';
import type { ConflictingVehicle, RoadUserKind, SignalState } from '../rules/types';
import type { Junction, Lane, WorldGraph } from '../world/types';
import type { SignalController } from '../world/signals';
import type { PedestrianSystem } from './pedestrians';
import {
  type Agent,
  AGENT_SIZES,
  type PathSegment,
  advance,
  chooseNext,
  distanceToSegmentEnd,
  forwardGap,
  laneSegment,
  lateralGap,
} from './agent';
import { type JunctionParticipant, conflictingWithPriority, junctionStop, occupyingJunction } from './junction-ai';
import { type StopPoint, driveLongitudinal, followingStop } from './longitudinal';

export interface EgoView {
  pos: Vec2;
  heading: number;
  speed: number;
  laneId?: string;
  s: number;
  junction?: { junctionId: string; approachId: string; manoeuvre: JunctionParticipant['manoeuvre']; distance: number; inside: boolean };
}

export interface TrafficOptions {
  targetCars: number;
  targetCyclists: number;
  imperfectChance: number;
}

const CAR_COLOURS = [0x27374d, 0x9db2bf, 0xa33a3a, 0x1b2430, 0xdde6ed, 0x3a5a40, 0x6b705c, 0xb08968, 0x264653];

export class TrafficSystem {
  readonly agents: Agent[] = [];
  /** Drills switch this off so only the scripted vehicles exist. */
  spawning = true;
  private rng: () => number;
  private counter = 0;
  private occupancy = new Map<string, Agent[]>();
  private stopPoints: { id: string; laneId: string; s: number; kind: 'BUS_STOP' | 'TRAM_STOP' }[] = [];
  private lastStop = new Map<string, string>();

  constructor(
    private graph: WorldGraph,
    private signals: SignalController,
    private pedestrians: PedestrianSystem,
    seed: number,
    private options: TrafficOptions,
  ) {
    this.rng = makeRng(seed ^ 0x2545f491);
    this.indexStops();
  }

  setOptions(options: Partial<TrafficOptions>): void {
    this.options = { ...this.options, ...options };
  }

  private indexStops(): void {
    for (const feature of this.graph.features) {
      if (feature.kind !== 'BUS_STOP' && feature.kind !== 'TRAM_STOP') continue;
      const wanted = feature.kind === 'TRAM_STOP' ? 'TRAM' : 'CAR';
      const lanes = [...this.graph.lanes.values()].filter(
        (l) => l.roadId === feature.roadId && l.kind === wanted && (wanted === 'TRAM' || l.rightmost),
      );
      for (const lane of lanes) {
        let bestS = 0;
        let bestD = Infinity;
        for (let s = 0; s < lane.length; s += 2) {
          const d = dist(samplePolyline(lane.path, s).point, feature.pos);
          if (d < bestD) {
            bestD = d;
            bestS = s;
          }
        }
        if (bestD < 14) this.stopPoints.push({ id: feature.id, laneId: lane.id, s: bestS, kind: feature.kind });
      }
    }
  }

  // --- spawning ---------------------------------------------------------------
  private spawnCandidates(kind: 'CAR' | 'BIKE' | 'TRAM'): Lane[] {
    return [...this.graph.lanes.values()].filter((l) => l.kind === kind && l.length > 26);
  }

  private makeAgent(kind: RoadUserKind, lane: Lane, s: number): Agent {
    const size = AGENT_SIZES[kind];
    const segment = laneSegment(lane);
    const sample = samplePolyline(lane.path, s);
    const desired =
      kind === 'BIKE'
        ? 4.6 + this.rng() * 1.6
        : kind === 'TRAM'
          ? ms(45)
          : kind === 'BUS'
            ? ms(42)
            : kind === 'TRUCK'
              ? ms(Math.min(80, lane.speedLimit))
              : ms(lane.speedLimit) * (0.88 + this.rng() * 0.2);
    const agent: Agent = {
      id: `${kind.toLowerCase()}_${this.counter++}`,
      kind,
      pos: sample.point,
      heading: Math.atan2(sample.tangent.z, sample.tangent.x),
      speed: Math.min(desired, ms(lane.speedLimit)) * 0.7,
      desiredSpeed: desired,
      segment,
      next: chooseNext(this.graph, segment, this.rng, kind === 'TRAM' ? (id) => id.includes(':tram') : undefined),
      s,
      lateral: 0,
      targetLateral: 0,
      indicator: 'OFF',
      hazardLights: false,
      braking: false,
      colour: CAR_COLOURS[Math.floor(this.rng() * CAR_COLOURS.length)],
      length: size.length,
      width: size.width,
      imperfect: this.rng() < this.options.imperfectChance,
      waiting: 0,
      stoppedForSign: false,
      dwellUntil: 0,
      siren: false,
      despawn: false,
      jitter: this.rng(),
    };
    this.agents.push(agent);
    return agent;
  }

  /** Keeps the world populated around the player. */
  populate(ego: Vec2, initial = false): void {
    if (!this.spawning && !initial) return;
    const cars = this.agents.filter((a) => a.kind === 'CAR' || a.kind === 'TRUCK').length;
    const bikes = this.agents.filter((a) => a.kind === 'BIKE').length;
    const trams = this.agents.filter((a) => a.kind === 'TRAM').length;
    const buses = this.agents.filter((a) => a.kind === 'BUS').length;

    if (cars < this.options.targetCars) {
      const lanes = this.spawnCandidates('CAR').filter((l) => {
        const d = dist(l.path[0], ego);
        return initial ? d < 420 : d > 90 && d < 420;
      });
      if (lanes.length > 0) {
        const lane = lanes[Math.floor(this.rng() * lanes.length)];
        const s = 6 + this.rng() * (lane.length - 12);
        const spot = samplePolyline(lane.path, s).point;
        if (this.isFree(lane.id, s, 12) && (initial || dist(spot, ego) > 45)) {
          const heavy = lane.zone === 'AUTOBAHN' || lane.zone === 'AUSSERORTS';
          this.makeAgent(heavy && this.rng() < 0.3 ? 'TRUCK' : 'CAR', lane, s);
        }
      }
    }
    if (bikes < this.options.targetCyclists) {
      const lanes = this.spawnCandidates('BIKE').filter((l) => dist(l.path[0], ego) < 400);
      if (lanes.length > 0) {
        const lane = lanes[Math.floor(this.rng() * lanes.length)];
        const s = 4 + this.rng() * (lane.length - 8);
        if (initial || dist(samplePolyline(lane.path, s).point, ego) > 45) this.makeAgent('BIKE', lane, s);
      }
    }
    if (trams < 2) {
      const lanes = this.spawnCandidates('TRAM');
      if (lanes.length > 0) this.makeAgent('TRAM', lanes[Math.floor(this.rng() * lanes.length)], 5);
    }
    if (buses < 1) {
      const lanes = this.spawnCandidates('CAR').filter((l) => this.stopPoints.some((p) => p.laneId === l.id));
      if (lanes.length > 0) this.makeAgent('BUS', lanes[Math.floor(this.rng() * lanes.length)], 5);
    }
  }

  private isFree(laneId: string, s: number, gap: number): boolean {
    return !this.agents.some((a) => a.segment.id === laneId && Math.abs(a.s - s) < gap);
  }

  /** An ambulance that comes up behind the player with blue light and siren (§ 38). */
  spawnEmergency(ego: EgoView): Agent | undefined {
    const lanes = this.spawnCandidates('CAR').filter((l) => {
      const start = l.path[0];
      const behind = dot(sub(start, ego.pos), dirOf(ego.heading)) < -20;
      return behind && dist(start, ego.pos) < 200 && l.zone !== 'TEMPO30';
    });
    if (lanes.length === 0) return undefined;
    const lane = lanes[Math.floor(this.rng() * lanes.length)];
    const agent = this.makeAgent('EMERGENCY', lane, 2);
    agent.siren = true;
    agent.desiredSpeed = ms(70);
    agent.colour = 0xf0f4f8;
    return agent;
  }

  // --- update -----------------------------------------------------------------
  update(dt: number, time: number, ego: EgoView): void {
    this.rebuildOccupancy(ego);
    const participants = this.participantsByJunction(time, ego);

    for (const agent of this.agents) {
      if (agent.despawn) continue;
      const stops: StopPoint[] = [];

      // Dwell at bus and tram stops.
      if (agent.kind === 'BUS' || agent.kind === 'TRAM') this.handleStops(agent, time, stops);
      if (time < agent.dwellUntil) {
        stops.push({ distance: 0, speed: 0, reason: 'haltestelle' });
      }

      const leader = this.leaderFor(agent);
      if (leader) stops.push(followingStop(leader.gap, leader.speed));

      const egoGap = this.egoGapFor(agent, ego);
      if (egoGap !== null) stops.push(followingStop(egoGap.gap, egoGap.speed));

      const pedestrianStop = this.pedestrians.obstacleFor(agent.pos, agent.heading);
      if (pedestrianStop !== null && agent.kind !== 'PEDESTRIAN') {
        stops.push({ distance: pedestrianStop, speed: 0, reason: 'fussgaenger' });
      }

      this.handleJunction(agent, time, participants, stops);
      this.handleIndicators(agent);

      if (agent.kind === 'EMERGENCY') {
        // Emergency vehicles keep going; they only slow for solid obstacles.
        for (const stop of stops) stop.distance = Math.max(stop.distance, stop.reason === 'leader' ? stop.distance : 0.5);
      }

      driveLongitudinal(agent, stops, dt);
      if (agent.speed < 0.3) agent.waiting += dt;
      else agent.waiting = 0;
      advance(agent, this.graph, this.rng, dt);
    }

    // Despawn far away or finished agents.
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const agent = this.agents[i];
      const far = dist(agent.pos, ego.pos) > 520;
      if (agent.despawn || (far && this.agents.length > 6)) this.agents.splice(i, 1);
    }
    this.populate(ego.pos);
  }

  private handleStops(agent: Agent, time: number, stops: StopPoint[]): void {
    for (const point of this.stopPoints) {
      if (point.laneId !== agent.segment.id) continue;
      const distance = point.s - agent.s;
      if (distance > -2 && distance < 30 && this.lastStop.get(agent.id) !== point.id) {
        stops.push({ distance: Math.max(0, distance), speed: 0, reason: 'haltestelle' });
        if (distance < 1.5 && agent.speed < 0.5) {
          this.lastStop.set(agent.id, point.id);
          agent.dwellUntil = time + (agent.kind === 'BUS' ? 13 : 11);
          agent.hazardLights = agent.kind === 'BUS';
        }
      }
    }
    if (time > agent.dwellUntil) agent.hazardLights = false;
  }

  private rebuildOccupancy(ego: EgoView): void {
    this.occupancy.clear();
    for (const agent of this.agents) {
      const list = this.occupancy.get(agent.segment.id) ?? [];
      list.push(agent);
      this.occupancy.set(agent.segment.id, list);
    }
    for (const list of this.occupancy.values()) list.sort((a, b) => a.s - b.s);
    void ego;
  }

  private leaderFor(agent: Agent): { gap: number; speed: number } | null {
    const onSegment = this.occupancy.get(agent.segment.id) ?? [];
    for (const other of onSegment) {
      if (other === agent || other.s <= agent.s) continue;
      if (Math.abs(other.lateral - agent.lateral) > 1.8) continue;
      return { gap: other.s - agent.s - (agent.length + other.length) / 2, speed: other.speed };
    }
    // Look into the next one or two segments.
    let accumulated = distanceToSegmentEnd(agent);
    let segment: PathSegment | undefined = agent.next;
    for (let depth = 0; depth < 2 && segment; depth++) {
      const list = this.occupancy.get(segment.id) ?? [];
      const first = list[0];
      if (first) {
        return { gap: accumulated + first.s - (agent.length + first.length) / 2, speed: first.speed };
      }
      accumulated += segment.length;
      segment = chooseNext(this.graph, segment, () => 0.5);
      if (accumulated > 70) break;
    }
    return null;
  }

  private egoGapFor(agent: Agent, ego: EgoView): { gap: number; speed: number } | null {
    const forward = forwardGap(agent, ego.pos);
    if (forward < 0.5 || forward > 45) return null;
    const lateral = Math.abs(
      dot(sub(ego.pos, agent.pos), rightNormal(dirOf(agent.heading))),
    );
    if (lateral > 2.4) return null;
    return { gap: forward - (agent.length / 2 + 2.3), speed: Math.max(0, ego.speed) };
  }

  /** Builds the right-of-way picture for every junction that currently matters. */
  private participantsByJunction(time: number, ego: EgoView): Map<string, JunctionParticipant[]> {
    const map = new Map<string, JunctionParticipant[]>();
    const push = (junctionId: string, participant: JunctionParticipant): void => {
      const list = map.get(junctionId) ?? [];
      list.push(participant);
      map.set(junctionId, list);
    };
    for (const agent of this.agents) {
      const inside = agent.segment.kind === 'LINK';
      if (inside && agent.segment.junctionId) {
        const junction = this.graph.junctions.get(agent.segment.junctionId);
        if (!junction) continue;
        push(agent.segment.junctionId, {
          id: agent.id,
          approachId: agent.segment.approachId ?? '',
          manoeuvre: agent.segment.manoeuvre ?? 'STRAIGHT',
          distanceToLine: -agent.s,
          speed: agent.speed,
          inside: true,
          inRoundabout: junction.control === 'ROUNDABOUT',
          emergency: agent.kind === 'EMERGENCY' && agent.siren,
          tram: agent.kind === 'TRAM',
          stopped: agent.speed < 0.4,
        });
        continue;
      }
      const next = agent.next;
      if (!next || next.kind !== 'LINK' || !next.junctionId) continue;
      const junction = this.graph.junctions.get(next.junctionId);
      if (!junction) continue;
      const approach = junction.approaches.find((a) => a.id === next.approachId);
      const distance = distanceToSegmentEnd(agent) - 1.2;
      if (distance > 60) continue;
      push(next.junctionId, {
        id: agent.id,
        approachId: next.approachId ?? '',
        manoeuvre: next.manoeuvre ?? 'STRAIGHT',
        distanceToLine: distance,
        speed: agent.speed,
        inside: false,
        emergency: agent.kind === 'EMERGENCY' && agent.siren,
        fromProperty: approach?.fromProperty,
        tram: agent.kind === 'TRAM',
        signal: this.signals.stateFor(junction, next.approachId ?? '', time),
        stopped: agent.speed < 0.4,
      });
    }
    if (ego.junction) {
      const junction = this.graph.junctions.get(ego.junction.junctionId);
      if (junction) {
        push(ego.junction.junctionId, {
          id: 'ego',
          approachId: ego.junction.approachId,
          manoeuvre: ego.junction.manoeuvre,
          distanceToLine: ego.junction.distance,
          speed: ego.speed,
          inside: ego.junction.inside && ego.junction.distance < 0,
          inRoundabout: junction.control === 'ROUNDABOUT' && ego.junction.distance < 0,
          signal: this.signals.stateFor(junction, ego.junction.approachId, time),
          stopped: ego.speed < 0.4,
        });
      }
    }
    return map;
  }

  private handleJunction(
    agent: Agent,
    time: number,
    participants: Map<string, JunctionParticipant[]>,
    stops: StopPoint[],
  ): void {
    const next = agent.next;
    if (agent.segment.kind === 'LINK' || !next || next.kind !== 'LINK' || !next.junctionId) return;
    const junction = this.graph.junctions.get(next.junctionId);
    if (!junction) return;
    const approach = junction.approaches.find((a) => a.id === next.approachId);
    const distance = distanceToSegmentEnd(agent) - 1.2;
    const me: JunctionParticipant = {
      id: agent.id,
      approachId: next.approachId ?? '',
      manoeuvre: next.manoeuvre ?? 'STRAIGHT',
      distanceToLine: distance,
      speed: agent.speed,
      inside: false,
      emergency: agent.kind === 'EMERGENCY' && agent.siren,
      fromProperty: approach?.fromProperty,
      tram: agent.kind === 'TRAM',
      signal: this.signals.stateFor(junction, next.approachId ?? '', time),
    };
    const others = participants.get(junction.id) ?? [];
    const outcome = junctionStop({
      junction,
      me,
      others,
      waiting: agent.waiting,
      stoppedForSign: agent.stoppedForSign,
      imperfect: agent.imperfect,
      jitter: agent.jitter,
      signal: me.signal ?? 'OFF',
      greenArrowSign: approach?.greenArrowSign ?? false,
      sign: approach?.sign ?? 'NONE',
    });
    if (outcome.needsFullStop && agent.speed < 0.3 && distance < 4) agent.stoppedForSign = true;
    if (outcome.stop) stops.push(outcome.stop);
  }

  private handleIndicators(agent: Agent): void {
    const next = agent.next;
    const distance = distanceToSegmentEnd(agent);
    if (agent.hazardLights) {
      agent.indicator = 'HAZARD';
      return;
    }
    if (agent.segment.kind === 'LINK') {
      const junction = agent.segment.junctionId ? this.graph.junctions.get(agent.segment.junctionId) : undefined;
      if (junction?.control === 'ROUNDABOUT') {
        // Indicate right when leaving the roundabout (RULES.md §5).
        agent.indicator = distance < 14 ? 'RIGHT' : 'OFF';
        return;
      }
      agent.indicator = agent.segment.manoeuvre === 'LEFT' ? 'LEFT' : agent.segment.manoeuvre === 'RIGHT' ? 'RIGHT' : 'OFF';
      return;
    }
    if (next && next.kind === 'LINK' && distance < 38) {
      const junction = next.junctionId ? this.graph.junctions.get(next.junctionId) : undefined;
      if (junction?.control === 'ROUNDABOUT') {
        agent.indicator = 'OFF'; // no indicator when entering a roundabout
        return;
      }
      agent.indicator = next.manoeuvre === 'LEFT' ? 'LEFT' : next.manoeuvre === 'RIGHT' ? 'RIGHT' : 'OFF';
      return;
    }
    agent.indicator = 'OFF';
  }

  // --- queries used to build the ego frame ------------------------------------
  conflictsForEgo(
    junction: Junction,
    me: JunctionParticipant,
    time: number,
    ego: EgoView,
  ): { conflicts: ConflictingVehicle[]; occupied: number } {
    const participants = this.participantsByJunction(time, ego).get(junction.id) ?? [];
    const yielding = conflictingWithPriority(junction, me, participants, { includeInside: false });
    const occupied = occupyingJunction(junction, me, participants).length;
    const conflicts = yielding.map((p) => {
      const agent = this.agents.find((a) => a.id === p.id);
      return {
        id: p.id,
        kind: (agent?.kind ?? 'CAR') as RoadUserKind,
        approachId: p.approachId,
        manoeuvre: p.manoeuvre,
        timeToConflict: Math.max(0, p.distanceToLine) / Math.max(2, p.speed),
        distance: p.distanceToLine,
        speed: p.speed,
        braking: agent?.braking ?? false,
        inRoundabout: p.inRoundabout,
        fromProperty: p.fromProperty,
      };
    });
    return { conflicts, occupied };
  }

  /** A bus standing at a stop with its hazard lights on (§ 20). */
  busHazardAhead(pos: Vec2, heading: number): { id: string; distance: number; sameDirection: boolean } | undefined {
    let best: { id: string; distance: number; sameDirection: boolean } | undefined;
    for (const agent of this.agents) {
      if (agent.kind !== 'BUS' || !agent.hazardLights) continue;
      const forward = dot(sub(agent.pos, pos), dirOf(heading));
      const lateral = Math.abs(dot(sub(agent.pos, pos), rightNormal(dirOf(heading))));
      if (forward < -26 || forward > 45 || lateral > 9) continue;
      const sameDirection = Math.cos(agent.heading - heading) > 0;
      const distance = forward - 6;
      // Nearest bus, not simply the first one in the agent list.
      if (!best || Math.abs(distance) < Math.abs(best.distance)) best = { id: agent.id, distance, sameDirection };
    }
    return best;
  }

  /** Closest cyclist beside or just ahead of the car, for the 1.5 m rule. */
  cyclistBeside(pos: Vec2, heading: number, halfWidth: number): { lateralGap: number; closing: boolean } | undefined {
    let best: { lateralGap: number; closing: boolean } | undefined;
    for (const agent of this.agents) {
      if (agent.kind !== 'BIKE') continue;
      // § 5 Abs. 4 is about overtaking: oncoming cyclists do not count.
      if (Math.cos(agent.heading - heading) < 0.5) continue;
      const delta = sub(agent.pos, pos);
      const forward = dot(delta, dirOf(heading));
      if (forward < -3 || forward > 9) continue;
      const lateral = Math.abs(dot(delta, rightNormal(dirOf(heading)))) - halfWidth - agent.width / 2;
      if (!best || lateral < best.lateralGap) best = { lateralGap: Math.max(0, lateral), closing: forward > 0 };
    }
    return best;
  }

  /** Is the exit of the junction blocked, so we would end up standing inside it (§ 11)? */
  exitBlocked(exitPoint: Vec2, heading: number): boolean {
    return this.agents.some((agent) => {
      if (agent.speed > 1.2) return false;
      // Only traffic queueing in our exit lane, not cars waiting at their own stop line.
      if (Math.cos(agent.heading - heading) < 0.7) return false;
      const forward = dot(sub(agent.pos, exitPoint), dirOf(heading));
      const lateral = Math.abs(dot(sub(agent.pos, exitPoint), rightNormal(dirOf(heading))));
      return forward > -2 && forward < 11 && lateral < 2.4;
    });
  }

  emergencyNear(pos: Vec2, heading: number): { distance: number; behind: boolean; agent: Agent } | undefined {
    for (const agent of this.agents) {
      if (agent.kind !== 'EMERGENCY' || !agent.siren) continue;
      const delta = sub(agent.pos, pos);
      const d = dist(agent.pos, pos);
      if (d > 120) continue;
      return { distance: d, behind: dot(delta, dirOf(heading)) < 0, agent };
    }
    return undefined;
  }

  signalFor(junction: Junction, approachId: string, time: number): SignalState {
    return this.signals.stateFor(junction, approachId, time);
  }

  /** Nearest vehicle ahead of the ego, for the following-distance hint. */
  leaderForEgo(pos: Vec2, heading: number): { distance: number; speed: number } | undefined {
    let best: { distance: number; speed: number } | undefined;
    for (const agent of this.agents) {
      const delta = sub(agent.pos, pos);
      const forward = dot(delta, dirOf(heading));
      const lateral = Math.abs(dot(delta, rightNormal(dirOf(heading))));
      if (forward < 1 || forward > 90 || lateral > 2.2) continue;
      if (!best || forward < best.distance) best = { distance: forward, speed: agent.speed };
    }
    return best;
  }

  reset(): void {
    this.agents.length = 0;
    this.lastStop.clear();
  }

  countByKind(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const agent of this.agents) out[agent.kind] = (out[agent.kind] ?? 0) + 1;
    return out;
  }

  /** Used by drills to place a specific car in a specific place. */
  spawnOnLane(kind: RoadUserKind, laneId: string, s: number, options: Partial<Agent> = {}): Agent | undefined {
    const lane = this.graph.lanes.get(laneId);
    if (!lane) return undefined;
    const agent = this.makeAgent(kind, lane, clamp(s, 0, Math.max(1, lane.length - 2)));
    Object.assign(agent, options);
    return agent;
  }

  nearbyLateralGap(agent: Agent, other: Agent): number {
    return lateralGap(agent, other);
  }
}
