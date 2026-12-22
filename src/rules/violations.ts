import type { Manoeuvre } from '../world/types';
import { MESSAGES } from './messages';
import { WALKING_PACE_KMH, gradeSpeeding, requiredCyclistGap } from './speed';
import type { EgoFrame, Severity, Violation, ViolationCode } from './types';

interface JunctionPass {
  key: string;
  junctionId: string;
  approachId: string;
  manoeuvre: Manoeuvre;
  firstSeen: number;
  fullStop: boolean;
  indicatorOnSince: number | null;
  /** Metres to the stop line when the indicator went on. */
  indicatorOnDistance: number;
  indicatorDirection: 'LEFT' | 'RIGHT' | null;
  shoulderOk: boolean;
  mirrorOk: boolean;
  crossed: boolean;
  lastDistance: number;
  amberSince: number | null;
  amberDistance: number;
  amberSpeed: number;
  /** Seconds spent standing at the line (rechts-vor-links deadlock timeout). */
  waitedAtLine: number;
  lastSeen: number;
  reported: Set<ViolationCode>;
  problems: number;
  closed: boolean;
}

const SHOULDER_WINDOW = 5;
const MIRROR_WINDOW = 7;
/** How late a conflicting vehicle may be when we pull out in front of it. */
const CONFLICT_SECONDS = 3;
/** A braking priority vehicle only counts as "braking because of us" when it is this close in time. */
const BRAKING_CONFLICT_SECONDS = 6;
/** RULES.md §4: indicate at least 3 s or ~30 m before the turn. */
const INDICATOR_MIN_SECONDS = 3;
const INDICATOR_MIN_METRES = 30;
/** Amber (§ 37 Abs. 2): could the driver have stopped comfortably? Reaction time and deceleration. */
const AMBER_REACTION_SECONDS = 1;
const AMBER_COMFORT_DECEL = 4;
/** RULES.md §3: after waiting this long in a rechts-vor-links deadlock the player may proceed carefully. */
const DEADLOCK_TIMEOUT = 5;
/** A junction pass survives short gaps in the junction context (localisation flicker). */
const PASS_GAP_SECONDS = 4;

export interface DetectorOptions {
  /** Metres before the stop line within which a stop counts as "at the line". */
  stopLineWindow?: number;
}

/**
 * Consumes ego frames and emits violations with StVO references and German explanations.
 * Pure in the sense that the same frame sequence always produces the same output.
 */
export class ViolationDetector {
  private passes = new Map<string, JunctionPass>();
  private activePassKey: string | null = null;
  private lastPass: JunctionPass | null = null;
  private passCounter = 0;
  private counter = 0;
  private prev: EgoFrame | null = null;
  private speedEpisode: Severity | null = null;
  private wrongWaySince: number | null = null;
  private tramBlockedSince: number | null = null;
  private keepRightSince: number | null = null;
  private emergencySince: number | null = null;
  private lastCollision = -99;
  private lastHarsh = -99;
  private indicatorStaleSince: number | null = null;
  private manoeuvreEpisode: string | null = null;
  private emergencyCooldownUntil = -99;
  private zebraReported = new Set<string>();
  private busReported = new Set<string>();
  /** Edge-triggered flags: report once per episode, then wait for a cooldown. */
  private flagActive = new Set<ViolationCode>();
  private flagCooldown = new Map<ViolationCode, number>();
  private cyclistReported = -99;
  private levelCrossingReported = -99;
  private goodEvents: Violation[] = [];

  constructor(private options: DetectorOptions = {}) {}

  /** Violations that were emitted as positive remarks (GOOD) since the last call. */
  takeGoodEvents(): Violation[] {
    const out = this.goodEvents;
    this.goodEvents = [];
    return out;
  }

  update(frame: EgoFrame): Violation[] {
    const out: Violation[] = [];
    this.checkSpeed(frame, out);
    this.checkLaneAndDirection(frame, out);
    this.checkVulnerableRoadUsers(frame, out);
    this.checkManoeuvreObservation(frame, out);
    this.checkMisc(frame, out);
    this.checkJunction(frame, out);
    this.prev = frame;
    return out;
  }

  private emit(
    out: Violation[],
    frame: EgoFrame,
    code: ViolationCode,
    overrides: Partial<Violation> = {},
  ): Violation {
    const spec = MESSAGES[code];
    const violation: Violation = {
      id: `v${++this.counter}`,
      code,
      severity: overrides.severity ?? spec.severity,
      category: overrides.category ?? spec.category,
      task: overrides.task ?? 'ALLGEMEIN',
      time: frame.time,
      message: overrides.message ?? spec.message,
      rule: overrides.rule ?? spec.rule,
      pos: frame.pos,
      replayFrom: Math.max(0, frame.time - 8),
      replayTo: frame.time + 2,
    };
    out.push(violation);
    const pass = this.activePassKey ? this.passes.get(this.activePassKey) : undefined;
    if (pass && violation.severity !== 'MINOR') pass.problems += 1;
    return violation;
  }

  private good(frame: EgoFrame, message: string, task: Violation['task']): void {
    this.goodEvents.push({
      id: `g${++this.counter}`,
      code: 'COLLISION',
      severity: 'GOOD',
      category: 'VERKEHRSBEOBACHTUNG',
      task,
      time: frame.time,
      message,
      rule: '',
      pos: frame.pos,
    });
  }

  private checkSpeed(frame: EgoFrame, out: Violation[]): void {
    const severity = gradeSpeeding(frame.speedKmh, frame.speedLimit, frame.zone);
    if (!severity) {
      this.speedEpisode = null;
      return;
    }
    const order: Severity[] = ['GOOD', 'MINOR', 'ERROR', 'SERIOUS'];
    if (this.speedEpisode && order.indexOf(severity) <= order.indexOf(this.speedEpisode)) return;
    this.speedEpisode = severity;
    const code: ViolationCode = frame.zone === 'LIVING_STREET' ? 'SPEEDING_SCHRITTGESCHWINDIGKEIT' : 'SPEEDING';
    const limit = frame.zone === 'LIVING_STREET' ? WALKING_PACE_KMH : frame.speedLimit;
    this.emit(out, frame, code, {
      severity,
      message: `${MESSAGES[code].message} (${Math.round(frame.speedKmh)} km/h bei erlaubten ${limit} km/h)`,
    });
  }

  private checkLaneAndDirection(frame: EgoFrame, out: Violation[]): void {
    if (frame.wrongWay) {
      if (this.wrongWaySince === null) this.wrongWaySince = frame.time;
      if (frame.time - this.wrongWaySince > 1.2 && !this.reportedRecently('WRONG_WAY', frame)) {
        this.emit(out, frame, 'WRONG_WAY');
        this.wrongWaySince = frame.time + 20;
      }
    } else {
      this.wrongWaySince = null;
    }

    if (frame.keepRightViolation) {
      if (this.keepRightSince === null) this.keepRightSince = frame.time;
      if (frame.time - this.keepRightSince > 6) {
        this.emit(out, frame, 'RECHTSFAHRGEBOT');
        this.keepRightSince = frame.time + 25;
      }
    } else {
      this.keepRightSince = null;
    }

    this.flag(out, frame, 'OVERTAKE_RIGHT', frame.overtakingOnRight, { task: 'UEBERHOLEN' });
    this.flag(out, frame, 'OVERTAKE_FORBIDDEN', frame.overtakeForbidden === true, { task: 'UEBERHOLEN' });
    this.flag(out, frame, 'RETTUNGSGASSE', frame.rettungsgasseMissing === true);

    if (frame.onTramTrack && frame.speed < 0.6) {
      if (this.tramBlockedSince === null) this.tramBlockedSince = frame.time;
      if (frame.time - this.tramBlockedSince > 3) {
        this.emit(out, frame, 'TRAM_BLOCKED');
        this.tramBlockedSince = frame.time + 20;
      }
    } else {
      this.tramBlockedSince = null;
    }
  }

  /** Emits once when `active` becomes true, then not again until it was false and the cooldown ran out. */
  private flag(out: Violation[], frame: EgoFrame, code: ViolationCode, active: boolean, overrides: Partial<Violation> = {}): void {
    if (!active) {
      this.flagActive.delete(code);
      return;
    }
    if (this.flagActive.has(code)) return;
    this.flagActive.add(code);
    if (frame.time < (this.flagCooldown.get(code) ?? -99)) return;
    this.flagCooldown.set(code, frame.time + 10);
    this.emit(out, frame, code, overrides);
  }

  private checkVulnerableRoadUsers(frame: EgoFrame, out: Violation[]): void {
    const zebra = frame.zebraAhead;
    if (zebra) {
      // One report per crossing and pass, not one per metre driven over it.
      const key = zebra.id ?? 'zebra';
      if (zebra.distance > 2) this.zebraReported.delete(key); // approaching again: re-arm
      const passing = zebra.distance < 1 && zebra.distance > -6;
      const tramStop = zebra.kind === 'TRAM';
      const tramText = {
        task: 'HALTESTELLE' as const,
        rule: '§ 20 Abs. 1 StVO',
        message: 'An der Haltestelle den Fahrgästen das Überqueren der Fahrbahn nicht ermöglicht.',
      };
      if (passing && (zebra.pedestrianOn || zebra.pedestrianHadToStop) && frame.speed > 1.2 && !this.zebraReported.has(key)) {
        this.zebraReported.add(key);
        this.emit(out, frame, 'ZEBRA_NOT_YIELDED', {
          task: 'FUSSGAENGERUEBERWEG',
          severity: zebra.pedestrianHadToStop ? 'SERIOUS' : 'ERROR',
          ...(tramStop ? tramText : {}),
        });
      } else if (passing && zebra.pedestrianWaiting && frame.speed > 3 && !this.zebraReported.has(key)) {
        this.zebraReported.add(key);
        this.emit(out, frame, 'ZEBRA_NOT_YIELDED', {
          task: 'FUSSGAENGERUEBERWEG',
          severity: 'ERROR',
          ...(tramStop ? tramText : {}),
        });
      }
    }

    const stop = frame.stopAhead;
    if (stop && stop.distance >= 6) this.busReported.delete(stop.id ?? 'bus'); // approaching again: re-arm
    if (stop && stop.kind === 'BUS_HAZARD' && stop.distance < 6 && stop.distance > -10) {
      const key = stop.id ?? 'bus';
      if (frame.speedKmh > WALKING_PACE_KMH + 3 && !this.busReported.has(key)) {
        this.busReported.add(key);
        this.emit(out, frame, 'BUS_HAZARD', {
          task: 'HALTESTELLE',
          severity: frame.speedKmh > 25 ? 'SERIOUS' : 'ERROR',
          message: `${MESSAGES.BUS_HAZARD.message} (${Math.round(frame.speedKmh)} km/h)`,
        });
      }
    }

    const cyclist = frame.cyclistBeside;
    if (cyclist && frame.time - this.cyclistReported > 6) {
      const required = requiredCyclistGap(frame.zone);
      if (cyclist.lateralGap < required - 0.1) {
        this.cyclistReported = frame.time;
        this.emit(out, frame, 'CYCLIST_DISTANCE', {
          severity: cyclist.lateralGap < 0.8 ? 'SERIOUS' : 'ERROR',
          message: `${MESSAGES.CYCLIST_DISTANCE.message} (${cyclist.lateralGap.toFixed(1)} m statt ${required} m)`,
        });
      }
    }

    const crossing = frame.levelCrossing;
    if (crossing && crossing.closed && crossing.distance < 0.5 && frame.time - this.levelCrossingReported > 10) {
      this.levelCrossingReported = frame.time;
      this.emit(out, frame, 'LEVEL_CROSSING', { task: 'BAHNUEBERGANG' });
    }

    const emergency = frame.emergency;
    if (emergency && !emergency.madeWay && emergency.distance < 60) {
      if (this.emergencySince === null) this.emergencySince = frame.time;
      const waited = frame.time - this.emergencySince;
      if (waited > 3 && frame.time >= this.emergencyCooldownUntil) {
        this.emit(out, frame, 'EMERGENCY_VEHICLE', { severity: waited > 6 ? 'SERIOUS' : 'ERROR' });
        this.emergencyCooldownUntil = frame.time + 15;
      }
    } else {
      // Making way (or the vehicle moving away) ends the episode; a later one starts from zero.
      this.emergencySince = null;
    }
  }

  private checkManoeuvreObservation(frame: EgoFrame, out: Violation[]): void {
    const pending = frame.pendingManoeuvre;
    if (!pending) {
      this.manoeuvreEpisode = null;
      return;
    }
    if (this.manoeuvreEpisode === pending.kind) return;
    this.manoeuvreEpisode = pending.kind;
    if (pending.kind === 'TURN_LEFT' || pending.kind === 'TURN_RIGHT') return; // graded with the junction
    const left = pending.kind !== 'LANE_CHANGE_RIGHT';
    const task = pending.kind === 'PULL_AWAY' ? 'ANFAHREN' : 'SPURWECHSEL';
    const shoulder = left ? frame.observation.shoulderLeft : frame.observation.shoulderRight;
    const mirror = left ? frame.observation.mirrorLeft : frame.observation.mirrorRight;
    const wanted = left ? 'LEFT' : 'RIGHT';
    if (frame.indicator !== wanted && frame.indicator !== 'HAZARD') {
      this.emit(out, frame, 'INDICATOR_MISSING', { task });
    }
    if (frame.time - mirror > MIRROR_WINDOW && frame.time - frame.observation.mirrorInterior > MIRROR_WINDOW) {
      this.emit(out, frame, 'NO_MIRROR_CHECK', { task });
    }
    if (frame.time - shoulder > SHOULDER_WINDOW) {
      this.emit(out, frame, 'NO_SHOULDER_CHECK', { task });
    }
  }

  private checkMisc(frame: EgoFrame, out: Violation[]): void {
    if (frame.collision && frame.time - this.lastCollision > 3) {
      this.lastCollision = frame.time;
      this.emit(out, frame, 'COLLISION', {
        message: `${MESSAGES.COLLISION.message} (${Math.round(frame.collision.impactSpeed * 3.6)} km/h)`,
      });
    }
    if (frame.intervention && frame.time - this.lastCollision > 2) {
      this.lastCollision = frame.time;
      this.emit(out, frame, 'INTERVENTION');
    }
    if (frame.acceleration < -6.5 && frame.speed > 3 && frame.time - this.lastHarsh > 8) {
      this.lastHarsh = frame.time;
      this.emit(out, frame, 'HARSH_BRAKING');
    }
    // Indicator left running while driving straight on.
    const straightOn = !frame.junction || frame.junction.distance > 45;
    if (straightOn && (frame.indicator === 'LEFT' || frame.indicator === 'RIGHT') && frame.speed > 4) {
      if (this.indicatorStaleSince === null) this.indicatorStaleSince = frame.time;
      if (frame.time - this.indicatorStaleSince > 8) {
        this.emit(out, frame, 'INDICATOR_NOT_CANCELLED');
        this.indicatorStaleSince = frame.time + 20;
      }
    } else {
      this.indicatorStaleSince = null;
    }
  }

  private reportedRecently(code: ViolationCode, frame: EgoFrame): boolean {
    void code;
    return this.wrongWaySince !== null && this.wrongWaySince > frame.time;
  }

  private passFor(frame: EgoFrame): JunctionPass | undefined {
    const j = frame.junction;
    if (!j) return undefined;
    // Reuse the pass while we are still on the same approach of the same junction. A fixed
    // time bucket would split one approach into two passes and lose the stop/indicator history.
    const last = this.lastPass;
    let pass =
      last && last.junctionId === j.id && last.approachId === j.approachId && frame.time - last.lastSeen < PASS_GAP_SECONDS
        ? last
        : undefined;
    if (!pass) {
      const key = `${j.id}:${j.approachId}:${++this.passCounter}`;
      pass = {
        key,
        junctionId: j.id,
        approachId: j.approachId,
        manoeuvre: j.manoeuvre,
        firstSeen: frame.time,
        fullStop: false,
        indicatorOnSince: null,
        indicatorOnDistance: j.distance,
        indicatorDirection: null,
        shoulderOk: false,
        mirrorOk: false,
        crossed: false,
        lastDistance: j.distance,
        amberSince: null,
        amberDistance: j.distance,
        amberSpeed: frame.speed,
        waitedAtLine: 0,
        lastSeen: frame.time,
        reported: new Set(),
        problems: 0,
        closed: false,
      };
      this.passes.set(key, pass);
    }
    pass.manoeuvre = j.manoeuvre;
    pass.lastSeen = frame.time;
    this.lastPass = pass;
    this.activePassKey = pass.key;
    return pass;
  }

  private checkJunction(frame: EgoFrame, out: Violation[]): void {
    const j = frame.junction;
    if (!j) {
      this.activePassKey = null;
      return;
    }
    const pass = this.passFor(frame);
    if (!pass) return;
    const stopWindow = this.options.stopLineWindow ?? 9;

    // Approach phase bookkeeping.
    const dt = this.prev ? Math.max(0, Math.min(0.5, frame.time - this.prev.time)) : 0;
    if (j.distance <= stopWindow && frame.speed < 0.35) {
      pass.fullStop = true;
      if (j.distance > -1) pass.waitedAtLine += dt;
    }
    if (j.distance <= 60) {
      const wanted = j.manoeuvre === 'LEFT' ? 'LEFT' : j.manoeuvre === 'RIGHT' ? 'RIGHT' : null;
      if (wanted && frame.indicator === wanted) {
        if (pass.indicatorOnSince === null) {
          pass.indicatorOnSince = frame.time;
          pass.indicatorOnDistance = j.distance;
          pass.indicatorDirection = wanted;
        }
      } else if (wanted && frame.indicator !== wanted && j.distance > 2) {
        pass.indicatorOnSince = null;
      }
      const shoulder = j.manoeuvre === 'LEFT' ? frame.observation.shoulderLeft : frame.observation.shoulderRight;
      if (j.distance < 30 && frame.time - shoulder < SHOULDER_WINDOW) pass.shoulderOk = true;
      const mirror = j.manoeuvre === 'LEFT' ? frame.observation.mirrorLeft : frame.observation.mirrorRight;
      if (frame.time - Math.max(mirror, frame.observation.mirrorInterior) < MIRROR_WINDOW) pass.mirrorOk = true;
    }
    if (j.signal === 'AMBER' && pass.amberSince === null) {
      pass.amberSince = frame.time;
      pass.amberDistance = j.distance;
      pass.amberSpeed = frame.speed;
    }
    if (j.signal !== 'AMBER' && j.signal !== 'RED') pass.amberSince = null;

    const crossingNow = !pass.crossed && j.distance <= 0 && pass.lastDistance > 0;
    pass.lastDistance = j.distance;
    const task = j.control === 'ROUNDABOUT' ? 'KREISVERKEHR' : j.junctionView.approaches.length > 3 ? 'KREUZUNG' : 'EINMUENDUNG';

    if (crossingNow) {
      pass.crossed = true;
      this.evaluateCrossing(frame, j, pass, out, task);
    }

    // Right of way while entering or inside the junction.
    if (j.distance < 2) {
      // RULES.md §3: in a rechts-vor-links deadlock the player may go carefully after a timeout.
      const deadlockWaived =
        j.control === 'RIGHT_BEFORE_LEFT' &&
        pass.waitedAtLine >= DEADLOCK_TIMEOUT &&
        j.conflicts.every((c) => c.speed < 0.5);
      for (const conflict of j.conflicts) {
        if (deadlockWaived) break;
        const dangerous =
          conflict.timeToConflict < CONFLICT_SECONDS ||
          (conflict.braking && conflict.timeToConflict < BRAKING_CONFLICT_SECONDS);
        if (!dangerous) continue;
        const code = this.conflictCode(j, conflict);
        if (pass.reported.has(code)) continue;
        pass.reported.add(code);
        this.emit(out, frame, code, { task });
      }
    }

    if (j.distance < 0 && j.exitBlocked && !pass.reported.has('JUNCTION_BLOCKED')) {
      pass.reported.add('JUNCTION_BLOCKED');
      this.emit(out, frame, 'JUNCTION_BLOCKED', { task });
    }

    // Leaving the junction: positive remark when everything was right.
    if (pass.crossed && j.distance < -8 && !pass.closed) {
      pass.closed = true;
      if (pass.problems === 0 && pass.manoeuvre !== 'STRAIGHT') {
        this.good(frame, 'Kreuzung sauber gefahren: Blinker, Schulterblick und Vorfahrt stimmten.', task);
      }
    }
  }

  private conflictCode(j: EgoFrame['junction'], conflict: { inRoundabout?: boolean; fromProperty?: boolean; approachId: string }): ViolationCode {
    if (!j) return 'RIGHT_OF_WAY';
    if (j.control === 'ROUNDABOUT' && conflict.inRoundabout) return 'ROUNDABOUT_ENTRY';
    if (j.junctionView.approaches.find((a) => a.id === j.approachId)?.fromProperty) return 'PROPERTY_EXIT';
    if (j.control === 'RIGHT_BEFORE_LEFT') return 'RIGHT_BEFORE_LEFT';
    if (j.manoeuvre === 'LEFT') return 'LEFT_TURN_ONCOMING';
    return 'RIGHT_OF_WAY';
  }

  private evaluateCrossing(
    frame: EgoFrame,
    j: NonNullable<EgoFrame['junction']>,
    pass: JunctionPass,
    out: Violation[],
    task: Violation['task'],
  ): void {
    // Signals (§ 37).
    if (j.signal === 'RED' || j.signal === 'RED_AMBER') {
      if (j.greenArrowSign && j.manoeuvre === 'RIGHT') {
        if (!pass.fullStop) this.emit(out, frame, 'GREEN_ARROW_ROLLING', { task });
      } else {
        this.emit(out, frame, 'RED_LIGHT', { task });
      }
    } else if (j.signal === 'AMBER' && pass.amberSince !== null) {
      // Only an error if a normal (not emergency) stop was possible when the light changed.
      const v = pass.amberSpeed;
      const needed = v * AMBER_REACTION_SECONDS + (v * v) / (2 * AMBER_COMFORT_DECEL);
      if (pass.amberDistance > needed) this.emit(out, frame, 'AMBER_LIGHT', { task });
    }

    // Stop sign (§ 8 Abs. 2, Zeichen 206).
    if (j.sign === 'STOP' && !pass.fullStop) this.emit(out, frame, 'STOP_SIGN_ROLLING', { task });

    // Roundabout (RULES.md §5): no indicator when entering. The turning procedure below
    // is for junctions; the roundabout entry is always a right-hand merge.
    if (j.control === 'ROUNDABOUT') {
      if (frame.indicator === 'LEFT') this.emit(out, frame, 'INDICATOR_WRONG', { task });
      return;
    }

    // Turning procedure (RULES.md §4).
    if (j.manoeuvre === 'LEFT' || j.manoeuvre === 'RIGHT') {
      if (pass.indicatorOnSince === null) {
        this.emit(out, frame, 'INDICATOR_MISSING', { task });
      } else {
        const seconds = frame.time - pass.indicatorOnSince;
        const metres = pass.indicatorOnDistance - j.distance;
        if (seconds < INDICATOR_MIN_SECONDS && metres < INDICATOR_MIN_METRES) {
          this.emit(out, frame, 'INDICATOR_LATE', { task });
        }
      }
      if (!pass.shoulderOk) this.emit(out, frame, 'NO_SHOULDER_CHECK', { task });
      if (!pass.mirrorOk) this.emit(out, frame, 'NO_MIRROR_CHECK', { task });
      const wrongSide =
        (j.manoeuvre === 'LEFT' && frame.lateralOffset < -0.9) || (j.manoeuvre === 'RIGHT' && frame.lateralOffset > 0.9);
      if (wrongSide) this.emit(out, frame, 'WRONG_LANE_POSITION', { task });
    }
    if (j.manoeuvre === 'STRAIGHT' && (frame.indicator === 'LEFT' || frame.indicator === 'RIGHT')) {
      this.emit(out, frame, 'INDICATOR_WRONG', { task });
    }
  }

  /** Forget everything, including cooldowns: the simulation clock may restart at 0. */
  reset(): void {
    this.passes.clear();
    this.prev = null;
    this.activePassKey = null;
    this.lastPass = null;
    this.speedEpisode = null;
    this.wrongWaySince = null;
    this.tramBlockedSince = null;
    this.keepRightSince = null;
    this.emergencySince = null;
    this.emergencyCooldownUntil = -99;
    this.lastCollision = -99;
    this.lastHarsh = -99;
    this.indicatorStaleSince = null;
    this.manoeuvreEpisode = null;
    this.zebraReported.clear();
    this.busReported.clear();
    this.flagActive.clear();
    this.flagCooldown.clear();
    this.cyclistReported = -99;
    this.levelCrossingReported = -99;
    this.goodEvents = [];
  }

  get previousFrame(): EgoFrame | null {
    return this.prev;
  }
}
