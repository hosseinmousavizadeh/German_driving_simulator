import { type Vec2, angleDiff, dist, dot, dirOf, rightNormal, sub } from '../core/math';
import type { Settings } from '../core/settings';
import type { DrivingTask } from '../rules/types';
import type { Simulation } from '../sim/simulation';
import { PHRASES, Voice, routeInstruction } from './instructions';
import { type Protocol, grade, liveVerdict } from './grading';
import { RouteGuide } from './route';

export type ExamPhase = 'INTRO' | 'CITY' | 'MANOEUVRE' | 'PULL_OVER' | 'DONE';

export interface ManoeuvreResult {
  name: string;
  passed: boolean;
  attempts: number;
  note: string;
}

type ManoeuvreKind = 'PARALLEL_PARKING' | 'EMERGENCY_STOP' | 'TURN_AROUND';

const MANOEUVRE_NAMES: Record<ManoeuvreKind, string> = {
  PARALLEL_PARKING: 'Rückwärts einparken (längs)',
  EMERGENCY_STOP: 'Gefahrenbremsung',
  TURN_AROUND: 'Umkehren',
};

export interface ExamOptions {
  /** Minutes of city driving before the manoeuvres. */
  cityMinutes?: number;
  manoeuvres?: ManoeuvreKind[];
}

/** Runs a practical-test style drive: route instructions, task detection, grading. */
export class ExamSession {
  phase: ExamPhase = 'INTRO';
  subtitle = '';
  subtitleUntil = 0;
  protocol?: Protocol;
  readonly tasks = new Set<DrivingTask>();
  readonly results: ManoeuvreResult[] = [];
  private route: RouteGuide;
  private voice: Voice;
  private announcedFor: string | null = null;
  private announcedNear: string | null = null;
  private startDistance: number;
  private citySeconds: number;
  private manoeuvreQueue: ManoeuvreKind[];
  private manoeuvreState: {
    kind: ManoeuvreKind;
    attempts: number;
    startedAt: number;
    startPos: Vec2;
    startHeading: number;
    reversed: boolean;
    peakDecel: number;
    commandAt: number;
  } | null = null;
  private lastJunctionId: string | null = null;
  /** Seconds the next manoeuvre has been waiting for a suitable place. */
  private manoeuvreWaiting = 0;
  /** Attempt number for a manoeuvre that is queued again for its repeat. */
  private retryAttempts = new Map<ManoeuvreKind, number>();
  private curveSince = 0;
  private pullOverSince = 0;

  constructor(private sim: Simulation, private settings: Settings, options: ExamOptions = {}) {
    this.route = new RouteGuide(sim.world.graph, settings.seed, { cityOnly: true, lookahead: 7 });
    this.voice = new Voice(settings.voice);
    this.startDistance = sim.car.state.odometer;
    this.citySeconds = (options.cityMinutes ?? 9) * 60;
    this.manoeuvreQueue = options.manoeuvres ?? this.pickManoeuvres();
    this.say(PHRASES.welcome, 9);
  }

  private pickManoeuvres(): ManoeuvreKind[] {
    // In the real test two of the Grundfahraufgaben are drawn (Anlage 7 FeV).
    const all: ManoeuvreKind[] = ['PARALLEL_PARKING', 'EMERGENCY_STOP', 'TURN_AROUND'];
    const index = Math.abs(this.settings.seed) % all.length;
    return [all[index], all[(index + 1) % all.length]];
  }

  private say(text: string, seconds = 6, priority: 'ROUTE' | 'TASK' | 'INFO' = 'ROUTE'): void {
    this.subtitle = text;
    this.subtitleUntil = this.sim.time + seconds;
    this.voice.say(text);
    void priority;
  }

  setVoice(enabled: boolean): void {
    this.voice.setEnabled(enabled);
  }

  get elapsed(): number {
    return this.sim.time;
  }

  get drivenMetres(): number {
    return this.sim.car.state.odometer - this.startDistance;
  }

  /** Called once per simulation step. */
  update(dt: number): void {
    const sim = this.sim;
    const frame = sim.frame;
    if (this.sim.time > this.subtitleUntil && this.subtitle) this.subtitle = '';
    this.detectTasks(dt);

    switch (this.phase) {
      case 'INTRO':
        if (frame.speed > 1.5) {
          this.phase = 'CITY';
          this.route.planFrom(frame.laneId ?? '');
        }
        break;
      case 'CITY':
        this.guideRoute();
        if (this.sim.time > this.citySeconds) {
          this.manoeuvreWaiting += dt;
          if (this.readyForNextManoeuvre()) this.startNextManoeuvre();
        }
        break;
      case 'MANOEUVRE':
        this.updateManoeuvre();
        break;
      case 'PULL_OVER':
        this.updatePullOver(dt);
        break;
      case 'DONE':
        break;
    }
  }

  // --- route -----------------------------------------------------------------
  private guideRoute(): void {
    const frame = this.sim.frame;
    const step = this.route.update(frame.laneId);
    if (!step) return;
    const junction = frame.junction;
    const distance = junction && junction.id === step.junctionId ? junction.distance : Infinity;
    const key = `${step.junctionId}:${step.manoeuvre}`;
    if (distance < 130 && this.announcedFor !== key) {
      this.announcedFor = key;
      this.say(routeInstruction(step, this.route.following));
    }
    if (distance < 32 && distance > 0 && this.announcedNear !== key && step.manoeuvre !== 'STRAIGHT') {
      this.announcedNear = key;
      this.say(routeInstruction(step, undefined, true), 4);
    }
  }

  // --- Fahraufgaben ----------------------------------------------------------
  private detectTasks(dt: number): void {
    const frame = this.sim.frame;
    const junction = frame.junction;
    if (junction && junction.distance < -2 && this.lastJunctionId !== junction.id) {
      this.lastJunctionId = junction.id;
      if (junction.control === 'ROUNDABOUT') this.tasks.add('KREISVERKEHR');
      else if (junction.junctionView.approaches.length > 3) this.tasks.add('KREUZUNG');
      else this.tasks.add('EINMUENDUNG');
    }
    if (frame.zebraAhead && frame.zebraAhead.distance < 0) this.tasks.add('FUSSGAENGERUEBERWEG');
    if (frame.stopAhead && frame.stopAhead.distance < 0) this.tasks.add('HALTESTELLE');
    if (frame.levelCrossing && frame.levelCrossing.distance < 0) this.tasks.add('BAHNUEBERGANG');
    if (frame.pendingManoeuvre?.kind.startsWith('LANE_CHANGE')) this.tasks.add('SPURWECHSEL');
    if (frame.pendingManoeuvre?.kind === 'PULL_AWAY') this.tasks.add('ANFAHREN');
    if (frame.zone === 'AUTOBAHN') this.tasks.add('EINFAEDELN');
    const steering = Math.abs(this.sim.car.state.steerAngle);
    if (steering > 0.08 && frame.speedKmh > 28) {
      this.curveSince += dt;
      if (this.curveSince > 1.2) this.tasks.add('KURVE');
    } else {
      this.curveSince = 0;
    }
  }

  // --- Grundfahraufgaben -----------------------------------------------------
  /**
   * The examiner only gives a task where it can be done: an emergency stop needs the car
   * moving (not waiting at a red light), parallel parking needs the bay just ahead.
   * A task that never finds its place is swapped for one that was not drawn.
   */
  private readyForNextManoeuvre(): boolean {
    const next = this.manoeuvreQueue[0];
    const frame = this.sim.frame;
    if (!next) return true;
    if (next === 'EMERGENCY_STOP') return frame.speedKmh >= 20 && frame.speedKmh <= 50 && !frame.junction?.inside;
    if (next === 'PARALLEL_PARKING') {
      const bay = this.sim.world.graph.features.find((f) => f.kind === 'PARKING_BAY');
      if (!bay) return true;
      const delta = sub(bay.pos, frame.pos);
      const ahead = dot(delta, dirOf(frame.heading));
      const sameWay = Math.cos(angleDiff(bay.heading, frame.heading)) > 0.8;
      if (sameWay && ahead > 15 && ahead < 120) return true;
      if (this.manoeuvreWaiting > 240) {
        const unused = (['TURN_AROUND', 'EMERGENCY_STOP'] as ManoeuvreKind[]).find((k) => !this.manoeuvreQueue.includes(k));
        if (unused) this.manoeuvreQueue[0] = unused;
        this.manoeuvreWaiting = 0;
      }
      return false;
    }
    return frame.speedKmh < 40;
  }

  private startNextManoeuvre(): void {
    this.manoeuvreWaiting = 0;
    const next = this.manoeuvreQueue.shift();
    if (!next) {
      this.phase = 'PULL_OVER';
      this.say(PHRASES.pullOver, 8, 'TASK');
      return;
    }
    this.phase = 'MANOEUVRE';
    const state = this.sim.car.state;
    const attempts = this.retryAttempts.get(next) ?? 1;
    this.retryAttempts.delete(next);
    this.manoeuvreState = {
      kind: next,
      attempts,
      startedAt: this.sim.time,
      startPos: { ...state.pos },
      startHeading: state.heading,
      reversed: false,
      peakDecel: 0,
      commandAt: this.sim.time,
    };
    this.say(
      next === 'PARALLEL_PARKING'
        ? PHRASES.parallelParking
        : next === 'EMERGENCY_STOP'
          ? PHRASES.emergencyStop
          : PHRASES.turnAround,
      8,
      'TASK',
    );
  }

  private finishManoeuvre(passed: boolean, note: string): void {
    const state = this.manoeuvreState;
    if (!state) return;
    if (!passed && state.attempts < 2 && state.kind === 'EMERGENCY_STOP') {
      // The repeat needs the car moving again, so it goes back through the readiness check.
      this.retryAttempts.set(state.kind, state.attempts + 1);
      this.manoeuvreQueue.unshift(state.kind);
      this.manoeuvreState = null;
      this.phase = 'CITY';
      this.say(`${note} Wir wiederholen die Aufgabe gleich. Fahren Sie bitte weiter.`, 7, 'TASK');
      return;
    }
    if (!passed && state.attempts < 2) {
      state.attempts += 1;
      state.startedAt = this.sim.time;
      state.commandAt = this.sim.time;
      state.startPos = { ...this.sim.car.state.pos };
      state.startHeading = this.sim.car.state.heading;
      state.reversed = false;
      state.peakDecel = 0;
      this.say(`${note} Bitte wiederholen Sie die Aufgabe.`, 7, 'TASK');
      return;
    }
    this.results.push({ name: MANOEUVRE_NAMES[state.kind], passed, attempts: state.attempts, note });
    this.tasks.add(state.kind === 'EMERGENCY_STOP' ? 'GEFAHRENBREMSUNG' : state.kind === 'TURN_AROUND' ? 'UMKEHREN' : 'PARKEN');
    this.manoeuvreState = null;
    this.say(passed ? 'Gut. Fahren Sie bitte weiter.' : 'Danke. Fahren Sie bitte weiter.', 5, 'TASK');
    // Back to normal driving; the next task is given once there is a suitable place.
    this.phase = 'CITY';
  }

  private updateManoeuvre(): void {
    const state = this.manoeuvreState;
    if (!state) {
      this.startNextManoeuvre();
      return;
    }
    const car = this.sim.car.state;
    const elapsed = this.sim.time - state.startedAt;
    if (car.speed < -0.3) state.reversed = true;
    state.peakDecel = Math.min(state.peakDecel, car.acceleration);

    if (state.kind === 'EMERGENCY_STOP') {
      if (elapsed < 1.2) return;
      if (Math.abs(car.speed) < 0.3) {
        const decel = -state.peakDecel;
        const straight = Math.abs(angleDiff(state.startHeading, car.heading)) < 0.12;
        if (decel > 5.5 && straight) this.finishManoeuvre(true, `Verzögerung ${decel.toFixed(1)} m/s².`);
        else if (!straight) this.finishManoeuvre(false, 'Das Fahrzeug ist beim Bremsen ausgebrochen.');
        else this.finishManoeuvre(false, `Zu schwach gebremst (${decel.toFixed(1)} m/s²).`);
      } else if (elapsed > 12) {
        this.finishManoeuvre(false, 'Keine Gefahrenbremsung durchgeführt.');
      }
      return;
    }

    if (state.kind === 'TURN_AROUND') {
      const turned = Math.abs(angleDiff(state.startHeading, car.heading));
      const back = dist(state.startPos, car.pos) < 45;
      if (turned > Math.PI - 0.5 && back && Math.abs(car.speed) < 0.4) {
        if (state.reversed) this.finishManoeuvre(true, 'Gewendet mit Rückwärtsgang.');
        else this.finishManoeuvre(false, 'Ohne Rückwärtsgang gewendet.');
      } else if (elapsed > 95) {
        this.finishManoeuvre(false, 'Wenden nicht abgeschlossen.');
      }
      return;
    }

    // Parallel parking into the marked gap.
    const bay = this.sim.world.graph.features.find((f) => f.kind === 'PARKING_BAY');
    if (!bay) {
      this.finishManoeuvre(true, 'Keine Parklücke verfügbar.');
      return;
    }
    const delta = sub(car.pos, bay.pos);
    const along = Math.abs(dot(delta, dirOf(bay.heading)));
    const lateral = Math.abs(dot(delta, rightNormal(dirOf(bay.heading))));
    const parallel = Math.abs(angleDiff(bay.heading, car.heading)) < 0.18;
    if (Math.abs(car.speed) < 0.25 && along < 2.6 && lateral < 2.2 && parallel && state.reversed && elapsed > 4) {
      this.finishManoeuvre(true, `Abstand zum Bordstein etwa ${Math.max(0, lateral - 1.1).toFixed(1)} m.`);
    } else if (elapsed > 150) {
      this.finishManoeuvre(false, 'Einparken nicht abgeschlossen.');
    }
  }

  // --- pulling over and the verdict ------------------------------------------
  private updatePullOver(dt: number): void {
    const frame = this.sim.frame;
    const car = this.sim.car.state;
    // Stopping at a red light or in a queue is not "rechts ran": the car has to be at the kerb.
    const atKerb = frame.lateralOffset < -0.5 || frame.laneKind === 'PARKING';
    const clearOfJunction = !frame.junction || frame.junction.distance > 10 || frame.junction.distance < -10;
    if (Math.abs(car.speed) < 0.3 && atKerb && clearOfJunction) {
      this.pullOverSince += dt;
      if (this.pullOverSince > 1.6) {
        this.tasks.add('ANHALTEN');
        this.finish();
      }
      return;
    }
    this.pullOverSince = 0;
  }

  finish(): Protocol {
    this.phase = 'DONE';
    const protocol = grade({
      violations: this.sim.violations,
      goodMarks: this.sim.goodMarks,
      durationSeconds: this.sim.time,
      distanceMetres: this.drivenMetres,
      errorsToFail: this.settings.errorsToFail,
      tasksCompleted: [...this.tasks],
      manoeuvres: this.results,
    });
    this.protocol = protocol;
    this.say(protocol.passed ? PHRASES.examPassed : PHRASES.examFailed, 10, 'INFO');
    return protocol;
  }

  /** Live warning shown in the HUD. */
  get warning(): string | undefined {
    const verdict = liveVerdict(this.sim.violations, this.settings.errorsToFail);
    return verdict.failed ? verdict.reason : undefined;
  }

  get manoeuvreName(): string | undefined {
    return this.manoeuvreState ? MANOEUVRE_NAMES[this.manoeuvreState.kind] : undefined;
  }

  get currentInstruction(): string {
    return this.subtitle;
  }

  /** The planned route as a polyline, for the minimap. */
  routePreview(): Vec2[] {
    const points: Vec2[] = [];
    for (const step of this.route.steps) {
      const lane = this.sim.world.graph.lanes.get(step.laneId);
      if (lane) points.push(...lane.path);
      const link = this.sim.world.graph.links.get(step.linkId);
      if (link) points.push(...link.path);
    }
    return points;
  }
}
