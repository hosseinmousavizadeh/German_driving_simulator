import { angleDiff } from '../core/math';
import type { Manoeuvre } from '../world/types';
import type { PriorityJunctionView, PriorityParty, PriorityVerdict } from './types';

export type Relation = 'SAME' | 'FROM_RIGHT' | 'FROM_LEFT' | 'OPPOSITE';

/**
 * How B stands relative to A, seen from A's driving seat.
 * Headings are directions of travel into the junction, 0 = east, growing clockwise on the map.
 */
export function relationBetween(headingA: number, headingB: number): Relation {
  const d = (angleDiff(headingA, headingB) * 180) / Math.PI;
  if (Math.abs(d) <= 30) return 'SAME';
  if (Math.abs(d) >= 150) return 'OPPOSITE';
  // B heading 90° anticlockwise from A means B travels across from A's right-hand side.
  return d < 0 ? 'FROM_RIGHT' : 'FROM_LEFT';
}

/** True when the two intended paths actually cross, so one of them has to give way. */
export function pathsConflict(
  relation: Relation,
  a: Manoeuvre,
  b: Manoeuvre,
  oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER' = 'VOREINANDER',
): boolean {
  if (relation === 'SAME') return false;
  if (relation === 'OPPOSITE') {
    // Oncoming traffic only conflicts when somebody crosses the other stream.
    if (a === 'LEFT' && b === 'LEFT') return oppositeLeftTurn === 'HINTEREINANDER';
    return a === 'LEFT' || b === 'LEFT';
  }
  // Crossing streams: a right turn stays in the nearest lane and clears the conflict area,
  // unless the other vehicle turns left and sweeps across that lane.
  if (relation === 'FROM_RIGHT') return a !== 'RIGHT' || b === 'LEFT';
  return b !== 'RIGHT' || a === 'LEFT';
}

function signRank(sign: string, bent: boolean): number {
  if (sign === 'PRIORITY' || sign === 'PRIORITY_AT_JUNCTION' || bent) return 1;
  return 0;
}

function signalAllowsGo(signal: string | undefined): boolean {
  return signal === 'GREEN' || signal === 'GREEN_ARROW' || signal === 'AMBER';
}

/** Rechts vor links (§8 Abs. 1 StVO): the vehicle from the right goes first. */
function rightBeforeLeft(relation: Relation, a: Manoeuvre, b: Manoeuvre): PriorityVerdict {
  if (!pathsConflict(relation, a, b)) return 'EITHER';
  if (relation === 'FROM_RIGHT') return 'B';
  if (relation === 'FROM_LEFT') return 'A';
  return turningRules(relation, a, b, 'VOREINANDER');
}

/** §9 Abs. 3 and 4: turning across oncoming traffic. */
function turningRules(
  relation: Relation,
  a: Manoeuvre,
  b: Manoeuvre,
  oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER',
): PriorityVerdict {
  if (!pathsConflict(relation, a, b, oppositeLeftTurn)) return 'EITHER';
  if (relation === 'OPPOSITE') {
    if (a === 'LEFT' && b === 'LEFT') return 'EITHER';
    if (a === 'LEFT') return 'B';
    if (b === 'LEFT') return 'A';
    return 'EITHER';
  }
  // Two vehicles on the priority road crossing each other (bent priority) fall back to §8.
  if (relation === 'FROM_RIGHT') return 'B';
  if (relation === 'FROM_LEFT') return 'A';
  return 'EITHER';
}

export interface PriorityInput {
  junction: PriorityJunctionView;
  a: PriorityParty;
  b: PriorityParty;
}

/**
 * Who may go first. Precedence (RULES.md §2):
 * emergency vehicle > traffic light > signs > rechts vor links,
 * with §10 (leaving property) and the roundabout rule on top of the signed level.
 */
export function whoHasPriority(input: PriorityInput): PriorityVerdict {
  const { junction, a, b } = input;
  const appA = junction.approaches.find((x) => x.id === a.approachId);
  const appB = junction.approaches.find((x) => x.id === b.approachId);
  if (!appA || !appB) return 'EITHER';
  const relation = relationBetween(appA.heading, appB.heading);

  // Normalise the optional flags: `undefined` must behave exactly like `false`,
  // otherwise a missing field silently decides who has priority.
  const emergencyA = a.emergency === true;
  const emergencyB = b.emergency === true;
  const circulatingA = a.inRoundabout === true;
  const circulatingB = b.inRoundabout === true;

  // §38: blue light and siren beat everything.
  if (emergencyA !== emergencyB) return emergencyA ? 'A' : 'B';

  // §10: leaving a property, car park or living street means yielding to everyone.
  const propertyA = a.fromProperty ?? appA.fromProperty ?? false;
  const propertyB = b.fromProperty ?? appB.fromProperty ?? false;
  if (propertyA !== propertyB) return propertyA ? 'B' : 'A';
  if (propertyA && propertyB) return rightBeforeLeft(relation, a.manoeuvre, b.manoeuvre);

  if (junction.control === 'ROUNDABOUT') {
    if (circulatingA !== circulatingB) return circulatingA ? 'A' : 'B';
    if (circulatingA && circulatingB) return 'EITHER';
    return rightBeforeLeft(relation, a.manoeuvre, b.manoeuvre);
  }

  if (junction.control === 'TRAFFIC_LIGHT') {
    const goA = signalAllowsGo(a.signal);
    const goB = signalAllowsGo(b.signal);
    // A green arrow light is a protected turn.
    if (a.signal === 'GREEN_ARROW' && b.signal !== 'GREEN_ARROW') return 'A';
    if (b.signal === 'GREEN_ARROW' && a.signal !== 'GREEN_ARROW') return 'B';
    if (goA !== goB) {
      // Zeichen 720 (Grünpfeil) lets you turn right on red, but only after stopping
      // and only without hindering anyone, so the green stream keeps priority.
      return goA ? 'A' : 'B';
    }
    if (!goA && !goB) {
      const arrowA = appA.greenArrowSign === true && a.manoeuvre === 'RIGHT';
      const arrowB = appB.greenArrowSign === true && b.manoeuvre === 'RIGHT';
      if (arrowA !== arrowB) return arrowA ? 'A' : 'B';
      return 'EITHER';
    }
    return turningRules(relation, a.manoeuvre, b.manoeuvre, junction.oppositeLeftTurn);
  }

  if (junction.control === 'TRAFFIC_LIGHT_OFF' || junction.control === 'PRIORITY_SIGNED' || junction.control === 'EXIT_FROM_PROPERTY') {
    const bentA = appA.bentPriorityTo !== undefined && appA.sign === 'PRIORITY';
    const bentB = appB.bentPriorityTo !== undefined && appB.sign === 'PRIORITY';
    const rankA = signRank(appA.sign, bentA);
    const rankB = signRank(appB.sign, bentB);
    if (rankA !== rankB) {
      if (!pathsConflict(relation, a.manoeuvre, b.manoeuvre, junction.oppositeLeftTurn)) return 'EITHER';
      return rankA > rankB ? 'A' : 'B';
    }
    return turningRules(relation, a.manoeuvre, b.manoeuvre, junction.oppositeLeftTurn);
  }

  // RIGHT_BEFORE_LEFT and anything unsignalled.
  const verdict = rightBeforeLeft(relation, a.manoeuvre, b.manoeuvre);
  return verdict;
}

/**
 * Four vehicles arriving together at a rechts-vor-links junction can lock each other
 * (RULES.md §3). Returns DEADLOCK when every party has somebody on its right.
 */
export function detectDeadlock(
  junction: PriorityJunctionView,
  parties: PriorityParty[],
): PriorityVerdict | 'DEADLOCK' {
  if (parties.length < 3) return 'EITHER';
  if (junction.control !== 'RIGHT_BEFORE_LEFT') return 'EITHER';
  const blocked = parties.every((p) =>
    parties.some((other) => other !== p && whoHasPriority({ junction, a: p, b: other }) === 'B'),
  );
  return blocked ? 'DEADLOCK' : 'EITHER';
}

/** Does this party have to yield to anybody in the list? */
export function mustYield(
  junction: PriorityJunctionView,
  me: PriorityParty,
  others: PriorityParty[],
): boolean {
  return others.some((other) => whoHasPriority({ junction, a: me, b: other }) === 'B');
}
