import { pathsConflict, relationBetween, whoHasPriority } from '../rules/priority';
import type { PriorityJunctionView, PriorityParty, SignalState } from '../rules/types';
import type { Junction, Manoeuvre } from '../world/types';
import type { StopPoint } from './longitudinal';

export interface JunctionParticipant {
  id: string;
  approachId: string;
  manoeuvre: Manoeuvre;
  /** Metres to the stop line; negative once past it. */
  distanceToLine: number;
  speed: number;
  inside: boolean;
  inRoundabout?: boolean;
  emergency?: boolean;
  fromProperty?: boolean;
  tram?: boolean;
  signal?: SignalState;
  /** Standing still right now. */
  stopped?: boolean;
}

const views = new WeakMap<Junction, PriorityJunctionView>();

export function junctionView(junction: Junction): PriorityJunctionView {
  const cached = views.get(junction);
  if (cached) return cached;
  const view: PriorityJunctionView = {
    id: junction.id,
    control: junction.control,
    oppositeLeftTurn: junction.oppositeLeftTurn,
    approaches: junction.approaches.map((a) => ({
      id: a.id,
      heading: a.heading,
      sign: a.sign,
      bentPriorityTo: a.bentPriorityTo,
      greenArrowSign: a.greenArrowSign,
      fromProperty: a.fromProperty,
    })),
  };
  views.set(junction, view);
  return view;
}

const toParty = (p: JunctionParticipant): PriorityParty => ({
  approachId: p.approachId,
  manoeuvre: p.manoeuvre,
  signal: p.signal,
  inRoundabout: p.inRoundabout,
  emergency: p.emergency,
  fromProperty: p.fromProperty,
  tram: p.tram,
});

export interface ConflictOptions {
  /**
   * Treat anybody already inside the junction as going first, even when they should
   * have yielded. AI drivers need that to avoid crashes; grading must not use it,
   * otherwise the player is blamed for somebody else's mistake.
   */
  includeInside?: boolean;
}

/** Vehicles still inside the junction whose path crosses ours, whoever has priority. */
export function occupyingJunction(
  junction: Junction,
  me: JunctionParticipant,
  others: JunctionParticipant[],
): JunctionParticipant[] {
  const view = junctionView(junction);
  const appA = view.approaches.find((a) => a.id === me.approachId);
  if (!appA) return [];
  return others.filter((other) => {
    if (other.id === me.id || !other.inside) return false;
    const appB = view.approaches.find((a) => a.id === other.approachId);
    if (!appB) return false;
    const relation = relationBetween(appA.heading, appB.heading);
    return pathsConflict(relation, me.manoeuvre, other.manoeuvre, view.oppositeLeftTurn);
  });
}

/** Everyone in `others` who may go before `me`, and is close enough to matter. */
export function conflictingWithPriority(
  junction: Junction,
  me: JunctionParticipant,
  others: JunctionParticipant[],
  options: ConflictOptions = { includeInside: true },
): JunctionParticipant[] {
  const view = junctionView(junction);
  const myTime = me.distanceToLine / Math.max(2.5, me.speed);
  const out: JunctionParticipant[] = [];
  for (const other of others) {
    if (other.id === me.id) continue;
    if (other.approachId === me.approachId && !other.inside) continue;
    const appA = view.approaches.find((a) => a.id === me.approachId);
    const appB = view.approaches.find((a) => a.id === other.approachId);
    if (!appA || !appB) continue;
    const relation = relationBetween(appA.heading, appB.heading);
    if (!pathsConflict(relation, me.manoeuvre, other.manoeuvre, view.oppositeLeftTurn)) continue;

    const verdict = whoHasPriority({ junction: view, a: toParty(me), b: toParty(other) });
    // Somebody already in the junction on a crossing path has to be let out, but that
    // is only a right-of-way question when they actually had priority.
    if (other.inside) {
      if (verdict === 'B' || options.includeInside) out.push(other);
      continue;
    }
    if (verdict !== 'B') continue;
    const otherTime = other.distanceToLine / Math.max(2.5, other.speed);
    const relevant = other.distanceToLine < 42 && (otherTime < myTime + 4 || other.distanceToLine < 10 || other.stopped);
    if (relevant) out.push(other);
  }
  return out;
}

export interface JunctionStopInput {
  junction: Junction;
  me: JunctionParticipant;
  others: JunctionParticipant[];
  /** Seconds the agent has already been standing at the junction. */
  waiting: number;
  /** Full stop already performed at a stop sign or Grünpfeil. */
  stoppedForSign: boolean;
  /** Drivers who sometimes take your right of way. */
  imperfect: boolean;
  jitter: number;
  signal: SignalState;
  greenArrowSign: boolean;
  sign: string;
}

export interface JunctionOutcome {
  stop: StopPoint | null;
  /** The agent needs a full standstill before it may continue. */
  needsFullStop: boolean;
  yieldingTo: JunctionParticipant[];
}

/** Decides whether an AI road user has to stop at the line, and why. */
export function junctionStop(input: JunctionStopInput): JunctionOutcome {
  const { junction, me, others, signal } = input;
  const distance = me.distanceToLine;
  const stopHere = (reason: string): StopPoint => ({ distance: Math.max(0, distance), speed: 0, reason });
  if (junction.control === 'LINK' || distance > 55 || distance < -0.5) {
    return { stop: null, needsFullStop: false, yieldingTo: [] };
  }

  const yieldingTo = conflictingWithPriority(junction, me, others);

  // Lights first (§ 37), then signs, then rechts vor links.
  if (signal === 'RED' || signal === 'RED_AMBER') {
    if (input.greenArrowSign && me.manoeuvre === 'RIGHT') {
      if (!input.stoppedForSign) return { stop: stopHere('gruenpfeil'), needsFullStop: true, yieldingTo };
      if (yieldingTo.length > 0) return { stop: stopHere('gruenpfeil-yield'), needsFullStop: false, yieldingTo };
    } else {
      return { stop: stopHere('rot'), needsFullStop: false, yieldingTo };
    }
  } else if (signal === 'AMBER') {
    const canStop = distance > me.speed * 1.1;
    if (canStop) return { stop: stopHere('gelb'), needsFullStop: false, yieldingTo };
  }

  if (input.sign === 'STOP' && !input.stoppedForSign) {
    return { stop: stopHere('stopschild'), needsFullStop: true, yieldingTo };
  }

  if (yieldingTo.length === 0) return { stop: null, needsFullStop: false, yieldingTo };

  // Deadlock resolution (RULES.md §3): after a while somebody waves the others through.
  const patience = 4.5 + input.jitter * 3;
  const nobodyMoving = yieldingTo.every((o) => o.speed < 0.4 && !o.inside);
  if (input.waiting > patience && nobodyMoving) {
    return { stop: null, needsFullStop: false, yieldingTo };
  }

  // Imperfect drivers occasionally pull out in front of somebody.
  if (input.imperfect && !yieldingTo.some((o) => o.inside) && input.jitter > 0.45) {
    const tight = yieldingTo.some((o) => o.distanceToLine / Math.max(2.5, o.speed) < 1.6);
    if (!tight) return { stop: null, needsFullStop: false, yieldingTo };
  }

  return { stop: stopHere('vorfahrt'), needsFullStop: false, yieldingTo };
}
