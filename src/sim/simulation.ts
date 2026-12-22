import { type Vec2, add, angleDiff, clamp, dirOf, dist, dot, kmh, ms, rightNormal, scale, sub } from '../core/math';
import { EventBus } from '../core/events';
import { RingBuffer } from '../core/ring-buffer';
import type { Settings } from '../core/settings';
import { ObservationTracker } from '../observation/tracker';
import type { EgoFrame, JunctionFrame, Violation } from '../rules/types';
import { ViolationDetector } from '../rules/violations';
import { CAR_LENGTH, CAR_WIDTH, Car, type CarInput } from '../vehicle/car';
import { type BerlinWorld, createBerlinWorld } from '../world/berlin';
import { LaneIndex } from '../world/lane-index';
import { Localiser } from '../world/localise';
import { SignalController } from '../world/signals';
import type { Feature } from '../world/types';
import { junctionView } from '../agents/junction-ai';
import { PedestrianSystem, type VehicleQuery } from '../agents/pedestrians';
import { type EgoView, TrafficSystem } from '../agents/traffic';
import { boxesOverlap, timeToCollision } from './collisions';

export interface Snapshot {
  time: number;
  ego: { pos: Vec2; heading: number; speed: number; steer: number; indicator: string; brake: boolean };
  agents: { id: string; kind: string; pos: Vec2; heading: number; indicator: string; braking: boolean; colour: number }[];
  pedestrians: { id: string; pos: Vec2; child: boolean }[];
}

export interface SimEvents extends Record<string, unknown> {
  violation: Violation;
  good: Violation;
  collision: { impactSpeed: number; otherId: string };
  intervention: { reason: string };
}

const DENSITY_TARGETS = {
  LOW: { targetCars: 12, targetCyclists: 4 },
  MEDIUM: { targetCars: 26, targetCyclists: 8 },
  HIGH: { targetCars: 42, targetCyclists: 14 },
};

export class Simulation {
  readonly world: BerlinWorld;
  readonly index: LaneIndex;
  readonly localiser: Localiser;
  readonly signals: SignalController;
  readonly pedestrians: PedestrianSystem;
  readonly traffic: TrafficSystem;
  readonly observation = new ObservationTracker();
  readonly detector = new ViolationDetector();
  readonly events = new EventBus<SimEvents>();
  readonly car: Car;
  readonly history = new RingBuffer<Snapshot>(2400);

  time = 0;
  frame: EgoFrame;
  violations: Violation[] = [];
  goodMarks: Violation[] = [];
  interventionCooldown = 0;
  private settings: Settings;
  private levelCrossing?: Feature;
  /** Arc length of the level crossing on each lane that leads over it. */
  private crossingOnLane = new Map<string, number>();
  private lastLaneId: string | undefined;
  private pendingUntil = 0;
  private pendingKind: EgoFrame['pendingManoeuvre'] | undefined;
  private standstillSince = 0;
  private movingSince = 0;
  private snapshotAccumulator = 0;
  private lastEmergencySpawn = -999;

  constructor(settings: Settings, start?: { pos: Vec2; heading: number }) {
    this.settings = settings;
    this.world = createBerlinWorld(settings.seed);
    this.index = new LaneIndex(this.world.graph);
    this.localiser = new Localiser(this.world.graph, this.index);
    this.signals = new SignalController(this.world.graph);
    this.pedestrians = new PedestrianSystem(this.world.graph, this.signals, settings.seed);
    const density = DENSITY_TARGETS[settings.density];
    this.traffic = new TrafficSystem(this.world.graph, this.signals, this.pedestrians, settings.seed, {
      ...density,
      imperfectChance: settings.imperfectDrivers,
    });
    this.levelCrossing = this.world.graph.features.find((f) => f.kind === 'LEVEL_CROSSING');
    if (this.levelCrossing) {
      for (const hit of this.index.candidates(this.levelCrossing.pos, 20)) {
        if (hit.lane.kind === 'CAR') this.crossingOnLane.set(hit.lane.id, hit.s);
      }
    }
    const startPose = start ?? this.defaultStart();
    this.car = new Car(startPose);
    this.car.setWet(settings.weather === 'RAIN');
    this.car.setGear('P');
    this.frame = this.buildFrame(0);
    for (let i = 0; i < 60; i++) this.traffic.populate(this.car.state.pos, true);
    for (let i = 0; i < 12; i++) this.pedestrians.populate(this.car.state.pos, 24);
  }

  /** Start on the Hauptstraße near the tram stop, pointing east. */
  private defaultStart(): { pos: Vec2; heading: number } {
    const lane = [...this.world.graph.lanes.values()].find(
      (l) => l.kind === 'CAR' && l.roadId.startsWith('kms@west') && l.dir === 1 && l.rightmost,
    );
    if (!lane) return { pos: { x: 0, z: 0 }, heading: 0 };
    const point = this.index.pointAt(lane, Math.min(40, lane.length / 2));
    // Parked at the right-hand kerb, as at the start of a real test.
    const normal = rightNormal(dirOf(point.heading));
    return { pos: add(point.point, scale(normal, 0.85)), heading: point.heading };
  }

  applySettings(settings: Settings): void {
    this.settings = settings;
    this.car.setWet(settings.weather === 'RAIN');
    const density = DENSITY_TARGETS[settings.density];
    this.traffic.setOptions({ ...density, imperfectChance: settings.imperfectDrivers });
  }

  get settingsValue(): Settings {
    return this.settings;
  }

  placeCar(pos: Vec2, heading: number): void {
    this.car.placeAt(pos, heading, 'D');
    this.localiser.reset();
    this.detector.reset();
    this.lastLaneId = undefined;
    this.frame = this.buildFrame(0);
  }

  step(input: CarInput, dt: number): void {
    this.time += dt;
    const intervention = this.checkIntervention(input);
    const effective = intervention ? { ...input, throttle: 0, brake: 1 } : input;
    this.car.step(effective, dt);
    this.observation.update(dt, this.time);

    const egoView = this.egoView();
    this.traffic.update(dt, this.time, egoView);
    this.pedestrians.update(dt, this.time, this.vehicleQueries());
    this.pedestrians.populate(this.car.state.pos, 26);
    this.maybeSpawnEmergency(egoView);

    const collision = this.detectCollision();
    this.frame = this.buildFrame(dt, collision, intervention);
    const found = this.detector.update(this.frame);
    for (const violation of found) {
      this.violations.push(violation);
      this.events.emit('violation', violation);
    }
    for (const good of this.detector.takeGoodEvents()) {
      this.goodMarks.push(good);
      this.events.emit('good', good);
    }
    if (collision) this.events.emit('collision', collision);
    if (intervention) this.events.emit('intervention', { reason: 'Notbremsung des Fahrlehrers' });

    this.snapshotAccumulator += dt;
    if (this.snapshotAccumulator >= 0.05) {
      this.snapshotAccumulator = 0;
      this.history.push(this.snapshot());
    }
  }

  private vehicleQueries(): VehicleQuery[] {
    const list: VehicleQuery[] = [
      {
        id: 'ego',
        pos: this.car.state.pos,
        heading: this.car.state.heading,
        speed: Math.abs(this.car.state.speed),
        isEgo: true,
      },
    ];
    for (const agent of this.traffic.agents) {
      list.push({ id: agent.id, pos: agent.pos, heading: agent.heading, speed: agent.speed, isEgo: false });
    }
    return list;
  }

  private egoView(): EgoView {
    const location = this.localiser.locate(this.car.state.pos, this.car.state.heading, this.car.state.indicator);
    const view: EgoView = {
      pos: this.car.state.pos,
      heading: this.car.state.heading,
      speed: Math.abs(this.car.state.speed),
      laneId: location.lane?.id,
      s: location.s,
    };
    if (location.junction) {
      view.junction = {
        junctionId: location.junction.junction.id,
        approachId: location.junction.approach.id,
        manoeuvre: location.junction.manoeuvre,
        distance: location.junction.distance,
        inside: location.junction.inside,
      };
    }
    return view;
  }

  private maybeSpawnEmergency(ego: EgoView): void {
    if (this.settings.density === 'LOW') return;
    if (this.time - this.lastEmergencySpawn < 180) return;
    if (this.traffic.agents.some((a) => a.kind === 'EMERGENCY')) return;
    if (Math.random() > 0.0008) return;
    this.lastEmergencySpawn = this.time;
    this.traffic.spawnEmergency(ego);
  }

  private checkIntervention(input: CarInput): boolean {
    if (this.interventionCooldown > this.time) return false;
    const state = this.car.state;
    if (Math.abs(state.speed) < 2) return false;
    let worst = Infinity;
    for (const agent of this.traffic.agents) {
      worst = Math.min(
        worst,
        timeToCollision(state.pos, state.heading, Math.abs(state.speed), agent, CAR_LENGTH),
      );
    }
    for (const pedestrian of this.pedestrians.pedestrians) {
      if (pedestrian.state !== 'CROSSING') continue;
      const ttc = timeToCollision(
        state.pos,
        state.heading,
        Math.abs(state.speed),
        { pos: pedestrian.pos, heading: pedestrian.heading, speed: pedestrian.speed, length: 0.6 },
        CAR_LENGTH,
      );
      worst = Math.min(worst, ttc);
    }
    if (worst < 0.75 && input.brake < 0.5) {
      this.interventionCooldown = this.time + 6;
      return true;
    }
    return false;
  }

  private detectCollision(): { impactSpeed: number; otherId: string } | undefined {
    const state = this.car.state;
    const egoBox = { pos: state.pos, heading: state.heading, length: CAR_LENGTH, width: CAR_WIDTH };
    for (const agent of this.traffic.agents) {
      if (boxesOverlap(egoBox, { pos: agent.pos, heading: agent.heading, length: agent.length, width: agent.width })) {
        const impact = Math.abs(state.speed - agent.speed * Math.cos(agent.heading - state.heading));
        this.car.state.speed *= 0.1;
        this.pushApart(agent.pos);
        return { impactSpeed: impact, otherId: agent.id };
      }
    }
    for (const parked of this.world.parkedCars) {
      const parkedPos = { x: parked.x, z: parked.z };
      if (dist(parkedPos, state.pos) > 8) continue;
      if (boxesOverlap(egoBox, { pos: parkedPos, heading: parked.heading, length: 4.4, width: 1.8 })) {
        const impact = Math.abs(state.speed);
        this.car.state.speed *= 0.1;
        this.pushApart(parkedPos);
        return { impactSpeed: impact, otherId: parked.id };
      }
    }
    for (const pedestrian of this.pedestrians.pedestrians) {
      if (pedestrian.state === 'DONE') continue;
      if (dist(pedestrian.pos, state.pos) > 5) continue;
      // The car position is the body centre, so test against the whole body, not a circle.
      if (boxesOverlap(egoBox, { pos: pedestrian.pos, heading: pedestrian.heading, length: 0.5, width: 0.5 })) {
        const impact = Math.abs(state.speed);
        this.car.state.speed *= 0.2;
        pedestrian.state = 'DONE';
        return { impactSpeed: impact, otherId: pedestrian.id };
      }
    }
    return undefined;
  }

  private pushApart(other: Vec2): void {
    const away = sub(this.car.state.pos, other);
    const length = Math.hypot(away.x, away.z) || 1;
    this.car.state.pos = add(this.car.state.pos, scale({ x: away.x / length, z: away.z / length }, 0.25));
  }

  private buildFrame(
    dt: number,
    collision?: { impactSpeed: number; otherId: string },
    intervention?: boolean,
  ): EgoFrame {
    const state = this.car.state;
    const location = this.localiser.locate(state.pos, state.heading, state.indicator);
    const speed = Math.abs(state.speed);

    // Lane change / pulling away detection for the observation rules.
    if (dt > 0) {
      if (speed > 0.4) this.movingSince = this.time;
      if (speed < 0.3) this.standstillSince = this.time;
      // § 10 applies when moving off from the kerb, not when a queue starts rolling again:
      // the car has to have been standing and be parked over to the right.
      const atKerb = -location.lateralOffset > 0.6;
      const stoodStill = this.movingSince - this.standstillSince < -1;
      const justPulledAway = speed > 0.8 && this.time - this.standstillSince < 0.6 && atKerb && stoodStill;
      const laneId = location.lane?.id;
      if (justPulledAway) {
        this.pendingKind = { kind: 'PULL_AWAY', distance: 0 };
        this.pendingUntil = this.time + 1.5;
      } else if (laneId && this.lastLaneId && laneId !== this.lastLaneId) {
        const previous = this.world.graph.lanes.get(this.lastLaneId);
        const current = location.lane;
        if (previous && current && previous.roadId === current.roadId && previous.dir === current.dir) {
          this.pendingKind = {
            kind: current.index < previous.index ? 'LANE_CHANGE_LEFT' : 'LANE_CHANGE_RIGHT',
            distance: 0,
          };
          this.pendingUntil = this.time + 1.5;
        }
      }
      if (laneId) this.lastLaneId = laneId;
    }

    const frame: EgoFrame = {
      time: this.time,
      pos: { ...state.pos },
      heading: state.heading,
      speed,
      speedKmh: kmh(speed),
      acceleration: state.acceleration,
      indicator: state.indicator,
      zone: location.zone,
      speedLimit: location.speedLimit,
      laneId: location.lane?.id,
      laneKind: location.lane?.kind,
      // Same convention as the localiser: positive = left of the lane centre.
      lateralOffset: location.lateralOffset,
      wrongWay: location.wrongWay,
      overtakingOnRight: false,
      onTramTrack: location.onTramTrack,
      observation: this.observation.timestamps(),
    };

    // Keep right (§ 2 Abs. 2) outside of overtaking. Innerorts, cars up to 3.5 t may choose
    // their lane freely on roads with several marked lanes per direction (§ 7 Abs. 3).
    const freeLaneChoice = location.zone !== 'AUSSERORTS' && location.zone !== 'AUTOBAHN';
    if (location.onLeftLane && speed > 8 && !freeLaneChoice) {
      const leader = this.traffic.leaderForEgo(state.pos, state.heading);
      frame.keepRightViolation = !leader || leader.distance > 45;
    }

    const zebra = this.pedestrians.crossingAhead(state.pos, state.heading, 45);
    if (zebra && (zebra.crossing.kind === 'ZEBRA' || zebra.crossing.kind === 'TRAM')) {
      frame.zebraAhead = {
        id: zebra.crossing.id,
        distance: zebra.distance,
        pedestrianOn: zebra.pedestrianOn,
        pedestrianWaiting: zebra.pedestrianWaiting,
        pedestrianHadToStop: zebra.pedestrianHadToStop,
        kind: zebra.crossing.kind,
      };
    }

    const hazard = this.pedestrians.hazardAhead(state.pos, state.heading, 45);
    if (hazard) frame.hazardAhead = hazard;

    const bus = this.traffic.busHazardAhead(state.pos, state.heading);
    if (bus) frame.stopAhead = { id: bus.id, distance: bus.distance, kind: 'BUS_HAZARD', sameDirection: bus.sameDirection };

    const cyclist = this.traffic.cyclistBeside(state.pos, state.heading, CAR_WIDTH / 2);
    if (cyclist && speed > 2) frame.cyclistBeside = cyclist;

    if (this.levelCrossing) {
      const distance = this.distanceToLevelCrossing(location.lane?.id, location.s);
      if (distance !== null) frame.levelCrossing = { distance, closed: this.levelCrossingClosed() };
    }

    const emergency = this.traffic.emergencyNear(state.pos, state.heading);
    if (emergency && emergency.behind && emergency.distance < 70) {
      const madeWay = location.lateralOffset < -0.7 || speed < 1.5;
      frame.emergency = { distance: emergency.distance, behind: true, madeWay };
    }

    if (collision) frame.collision = { otherId: collision.otherId, impactSpeed: collision.impactSpeed };
    if (intervention) frame.intervention = true;
    if (this.time < this.pendingUntil && this.pendingKind) frame.pendingManoeuvre = this.pendingKind;

    if (location.junction) {
      const { junction, approach, distance, inside, manoeuvre } = location.junction;
      const signal = this.signals.stateFor(junction, approach.id, this.time);
      const me = {
        id: 'ego',
        approachId: approach.id,
        manoeuvre,
        distanceToLine: distance,
        speed,
        inside: inside && distance < 0,
        inRoundabout: junction.control === 'ROUNDABOUT' && distance < 0,
        signal,
        fromProperty: approach.fromProperty,
      };
      const { conflicts, occupied } = this.traffic.conflictsForEgo(junction, me, this.time, this.egoView());
      const exit = this.exitFor(location.junction.linkId, approach.heading, junction.pos, junction.radius);
      const junctionFrame: JunctionFrame = {
        id: junction.id,
        control: junction.control,
        approachId: approach.id,
        manoeuvre,
        distance,
        signal,
        sign: approach.sign,
        greenArrowSign: approach.greenArrowSign,
        zebra: approach.zebra,
        bikeLaneOnRight: approach.hasBikeLane,
        tramTracks: approach.tram,
        conflicts,
        occupied,
        inside,
        exitBlocked: distance < 6 && distance > -2 ? this.traffic.exitBlocked(exit.point, exit.heading) : false,
        junctionView: junctionView(junction),
      };
      frame.junction = junctionFrame;
    }

    // Overtaking on the right is only an offence where traffic is not queueing.
    if (location.lane && (location.zone === 'AUTOBAHN' || location.zone === 'AUSSERORTS') && speed > ms(60)) {
      const left = this.traffic.agents.find((agent) => {
        const delta = sub(agent.pos, state.pos);
        const forward = dot(delta, dirOf(state.heading));
        const lateral = dot(delta, rightNormal(dirOf(state.heading)));
        return Math.abs(forward) < 8 && lateral < -2 && lateral > -5 && agent.speed < speed - 2;
      });
      frame.overtakingOnRight = !!left && location.lane.rightmost;
    }

    return frame;
  }

  /**
   * Where the car will leave the junction: the start of the lane its link leads to, in that
   * lane's direction. Falls back to straight ahead when the link is unknown.
   */
  private exitFor(linkId: string | undefined, heading: number, centre: Vec2, radius: number): { point: Vec2; heading: number } {
    const link = linkId ? this.world.graph.links.get(linkId) : undefined;
    const lane = link ? this.world.graph.lanes.get(link.toLane) : undefined;
    if (lane && lane.path.length >= 2) {
      const a = lane.path[0];
      const b = lane.path[1];
      return { point: a, heading: Math.atan2(b.z - a.z, b.x - a.x) };
    }
    return { point: add(centre, scale(dirOf(heading), radius + 4)), heading };
  }

  /** Metres along the lane graph to the level crossing, or null if it is not ahead. */
  private distanceToLevelCrossing(laneId: string | undefined, s: number): number | null {
    if (!laneId) return null;
    const direct = this.crossingOnLane.get(laneId);
    if (direct !== undefined) {
      const distance = direct - s;
      return distance > -25 ? distance : null;
    }
    let travelled = 0;
    let currentId = laneId;
    let currentS = s;
    for (let hop = 0; hop < 3; hop++) {
      const lane = this.world.graph.lanes.get(currentId);
      if (!lane) return null;
      travelled += lane.length - currentS;
      if (travelled > 260) return null;
      const links = this.world.graph.outLinks.get(currentId) ?? [];
      let found: number | null = null;
      for (const link of links) {
        const onNext = this.crossingOnLane.get(link.toLane);
        if (onNext !== undefined) found = travelled + link.length + onNext;
      }
      if (found !== null) return found;
      const next = links[0];
      if (!next) return null;
      currentId = next.toLane;
      currentS = 0;
      travelled += next.length;
    }
    return null;
  }

  /** Drills can force the barrier down (null = normal timetable). */
  levelCrossingForced: boolean | null = null;

  levelCrossingClosed(): boolean {
    if (this.levelCrossingForced !== null) return this.levelCrossingForced;
    return this.time % 150 < 22;
  }

  /** How far the barrier has come down, for the renderer. */
  levelCrossingPhase(): number {
    return clamp((this.time % 150) / 6, 0, 1);
  }

  snapshot(): Snapshot {
    return {
      time: this.time,
      ego: {
        pos: { ...this.car.state.pos },
        heading: this.car.state.heading,
        speed: this.car.state.speed,
        steer: this.car.state.steerAngle,
        indicator: this.car.state.indicator,
        brake: this.car.state.brakeLights,
      },
      agents: this.traffic.agents.map((a) => ({
        id: a.id,
        kind: a.kind,
        pos: { ...a.pos },
        heading: a.heading,
        indicator: a.indicator,
        braking: a.braking,
        colour: a.colour,
      })),
      pedestrians: this.pedestrians.pedestrians
        .filter((p) => p.state !== 'DONE')
        .map((p) => ({ id: p.id, pos: { ...p.pos }, child: p.child })),
    };
  }

  /** Signed angle between the car and its lane, for the HUD hints. */
  laneAngleError(): number {
    const location = this.localiser.locate(this.car.state.pos, this.car.state.heading, this.car.state.indicator);
    if (!location.lane) return 0;
    const hit = this.index.candidates(this.car.state.pos, 12).find((c) => c.lane.id === location.lane?.id);
    return hit ? angleDiff(hit.heading, this.car.state.heading) : 0;
  }

  reset(start?: { pos: Vec2; heading: number }): void {
    const pose = start ?? this.defaultStart();
    this.car.placeAt(pose.pos, pose.heading, 'P');
    this.traffic.reset();
    this.pedestrians.reset();
    this.detector.reset();
    this.observation.reset();
    this.localiser.reset();
    this.violations = [];
    this.goodMarks = [];
    this.history.clear();
    this.levelCrossingForced = null;
    this.time = 0;
    // Everything that stores an absolute sim time must restart with the clock.
    this.interventionCooldown = 0;
    this.pendingUntil = 0;
    this.pendingKind = undefined;
    this.standstillSince = 0;
    this.movingSince = 0;
    this.snapshotAccumulator = 0;
    this.lastEmergencySpawn = -999;
    this.lastLaneId = undefined;
    for (let i = 0; i < 40; i++) this.traffic.populate(this.car.state.pos, true);
    this.frame = this.buildFrame(0);
  }
}
