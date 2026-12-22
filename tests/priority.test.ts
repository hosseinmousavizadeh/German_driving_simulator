import { describe, expect, it } from 'vitest';
import { detectDeadlock, pathsConflict, relationBetween, whoHasPriority } from '../src/rules/priority';
import { conflictingWithPriority, occupyingJunction } from '../src/agents/junction-ai';
import type { Junction } from '../src/world/types';
import type { PriorityJunctionView, PriorityParty, PriorityVerdict } from '../src/rules/types';
import type { JunctionControl, Manoeuvre, PrioritySign } from '../src/world/types';

const N = Math.PI / 2; // arriving from the north, driving south
const E = Math.PI; // arriving from the east, driving west
const S = -Math.PI / 2; // arriving from the south, driving north
const W = 0; // arriving from the west, driving east

interface ApproachSpec {
  id: string;
  heading: number;
  sign?: PrioritySign;
  bentPriorityTo?: string;
  greenArrowSign?: boolean;
  fromProperty?: boolean;
}

function junction(
  control: JunctionControl,
  approaches: ApproachSpec[],
  oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER' = 'VOREINANDER',
): PriorityJunctionView {
  return {
    id: 'j',
    control,
    oppositeLeftTurn,
    approaches: approaches.map((a) => ({ sign: 'NONE' as PrioritySign, ...a })),
  };
}

const party = (approachId: string, manoeuvre: Manoeuvre, extra: Partial<PriorityParty> = {}): PriorityParty => ({
  approachId,
  manoeuvre,
  ...extra,
});

const rvl = junction('RIGHT_BEFORE_LEFT', [
  { id: 'n', heading: N },
  { id: 'e', heading: E },
  { id: 's', heading: S },
  { id: 'w', heading: W },
]);

/** Priority road west<->east, minor road north<->south. */
const signed = junction('PRIORITY_SIGNED', [
  { id: 'n', heading: N, sign: 'GIVE_WAY' },
  { id: 'e', heading: E, sign: 'PRIORITY' },
  { id: 's', heading: S, sign: 'GIVE_WAY' },
  { id: 'w', heading: W, sign: 'PRIORITY' },
]);

const stopped = junction('PRIORITY_SIGNED', [
  { id: 'n', heading: N, sign: 'STOP' },
  { id: 'e', heading: E, sign: 'PRIORITY' },
  { id: 's', heading: S, sign: 'STOP' },
  { id: 'w', heading: W, sign: 'PRIORITY' },
]);

/** Abknickende Vorfahrt: priority comes from the west and bends to the south. */
const bent = junction('PRIORITY_SIGNED', [
  { id: 'n', heading: N, sign: 'GIVE_WAY' },
  { id: 'e', heading: E, sign: 'GIVE_WAY' },
  { id: 's', heading: S, sign: 'PRIORITY', bentPriorityTo: 'w' },
  { id: 'w', heading: W, sign: 'PRIORITY', bentPriorityTo: 's' },
]);

const lights = junction('TRAFFIC_LIGHT', [
  { id: 'n', heading: N },
  { id: 'e', heading: E },
  { id: 's', heading: S, greenArrowSign: true },
  { id: 'w', heading: W },
]);

const roundabout = junction('ROUNDABOUT', [
  { id: 'n', heading: N, sign: 'GIVE_WAY' },
  { id: 'e', heading: E, sign: 'GIVE_WAY' },
  { id: 's', heading: S, sign: 'GIVE_WAY' },
  { id: 'w', heading: W, sign: 'GIVE_WAY' },
]);

const driveway = junction('EXIT_FROM_PROPERTY', [
  { id: 'w', heading: W, sign: 'PRIORITY' },
  { id: 'e', heading: E, sign: 'PRIORITY' },
  { id: 'drv', heading: N, sign: 'NONE', fromProperty: true },
]);

const lightsOff = junction('TRAFFIC_LIGHT_OFF', [
  { id: 'n', heading: N, sign: 'GIVE_WAY' },
  { id: 'e', heading: E, sign: 'PRIORITY' },
  { id: 's', heading: S, sign: 'GIVE_WAY' },
  { id: 'w', heading: W, sign: 'PRIORITY' },
]);

/** The same unsignalled crossroads as a world junction, for the agent-level helpers. */
const rvlJunction: Junction = {
  id: 'j',
  pos: { x: 0, z: 0 },
  control: 'RIGHT_BEFORE_LEFT',
  radius: 8,
  oppositeLeftTurn: 'VOREINANDER',
  approaches: ['n', 'e', 's', 'w'].map((id, index) => ({
    id,
    roadId: id,
    roadName: id,
    heading: [N, E, S, W][index],
    pos: { x: 0, z: 0 },
    sign: 'NONE' as const,
    hasBikeLane: false,
    fromProperty: false,
    zone: 'TEMPO30' as const,
    zebra: false,
    greenArrowSign: false,
    noEntry: false,
    tram: false,
    stopLineDistance: 9,
    canArrive: true,
    canDepart: true,
  })),
};

interface Case {
  name: string;
  j: PriorityJunctionView;
  a: PriorityParty;
  b: PriorityParty;
  expect: PriorityVerdict;
}

const cases: Case[] = [
  // --- rechts vor links (§ 8 Abs. 1) ---
  { name: 'RVL: car from the right has priority', j: rvl, a: party('w', 'STRAIGHT'), b: party('s', 'STRAIGHT'), expect: 'B' },
  { name: 'RVL: car from the left must wait', j: rvl, a: party('w', 'STRAIGHT'), b: party('n', 'STRAIGHT'), expect: 'A' },
  {
    name: 'RVL: car from the right keeps priority even when it arrives later',
    j: rvl,
    a: party('w', 'STRAIGHT', { waitedSeconds: 6 }),
    b: party('s', 'STRAIGHT', { waitedSeconds: 0 }),
    expect: 'B',
  },
  { name: 'RVL: both turning right, no conflict', j: rvl, a: party('w', 'RIGHT'), b: party('s', 'RIGHT'), expect: 'EITHER' },
  { name: 'RVL: my right turn vs straight traffic from the right', j: rvl, a: party('w', 'RIGHT'), b: party('s', 'STRAIGHT'), expect: 'EITHER' },
  { name: 'RVL: my right turn vs left-turner from the right', j: rvl, a: party('w', 'RIGHT'), b: party('s', 'LEFT'), expect: 'B' },
  { name: 'RVL: my left turn vs car from the right', j: rvl, a: party('w', 'LEFT'), b: party('s', 'STRAIGHT'), expect: 'B' },
  { name: 'RVL: my left turn vs car from the left', j: rvl, a: party('w', 'LEFT'), b: party('n', 'STRAIGHT'), expect: 'A' },
  { name: 'RVL: oncoming straight traffic, no conflict', j: rvl, a: party('w', 'STRAIGHT'), b: party('e', 'STRAIGHT'), expect: 'EITHER' },
  { name: 'RVL: left turn against oncoming traffic yields (§ 9 Abs. 3)', j: rvl, a: party('w', 'LEFT'), b: party('e', 'STRAIGHT'), expect: 'B' },
  { name: 'RVL: oncoming left-turner must let me pass', j: rvl, a: party('w', 'STRAIGHT'), b: party('e', 'LEFT'), expect: 'A' },
  { name: 'RVL: same approach, no conflict', j: rvl, a: party('w', 'LEFT'), b: party('w', 'STRAIGHT'), expect: 'EITHER' },

  // --- signed priority (Zeichen 205/206/306) ---
  { name: 'Signed: priority road beats give way', j: signed, a: party('w', 'STRAIGHT'), b: party('s', 'STRAIGHT'), expect: 'A' },
  { name: 'Signed: give way yields even coming from the right', j: signed, a: party('s', 'STRAIGHT'), b: party('w', 'STRAIGHT'), expect: 'B' },
  { name: 'Signed: minor right-turner still yields to the priority road', j: signed, a: party('s', 'RIGHT'), b: party('w', 'STRAIGHT'), expect: 'B' },
  { name: 'Signed: minor road right turn does not conflict with the other minor road', j: signed, a: party('s', 'RIGHT'), b: party('n', 'STRAIGHT'), expect: 'EITHER' },
  { name: 'Signed: two minor roads fall back to rechts vor links', j: signed, a: party('n', 'STRAIGHT'), b: party('w', 'LEFT'), expect: 'B' },
  { name: 'Signed: left turn off the priority road yields to oncoming priority traffic', j: signed, a: party('w', 'LEFT'), b: party('e', 'STRAIGHT'), expect: 'B' },
  { name: 'Stop sign: still only "yield", the stop itself is a separate duty', j: stopped, a: party('n', 'STRAIGHT'), b: party('w', 'STRAIGHT'), expect: 'B' },
  { name: 'Lights switched off: the signs apply', j: lightsOff, a: party('w', 'STRAIGHT'), b: party('s', 'STRAIGHT'), expect: 'A' },

  // --- abknickende Vorfahrt ---
  { name: 'Bent priority: following the bend beats the minor road', j: bent, a: party('w', 'LEFT'), b: party('n', 'STRAIGHT'), expect: 'A' },
  { name: 'Bent priority: the minor road yields even from the right', j: bent, a: party('n', 'STRAIGHT'), b: party('w', 'LEFT'), expect: 'B' },
  { name: 'Bent priority: leaving the bend straight on yields to the bend', j: bent, a: party('w', 'STRAIGHT'), b: party('s', 'STRAIGHT'), expect: 'B' },
  {
    // Both are on the minor roads, so § 8 Abs. 1 applies between them: A from the north
    // has the east approach on its left, so A goes first.
    name: 'Bent priority: two minor roads use rechts vor links',
    j: bent,
    a: party('n', 'STRAIGHT'),
    b: party('e', 'STRAIGHT'),
    expect: 'A',
  },

  // --- traffic lights (§ 37) ---
  { name: 'Lights: green beats red', j: lights, a: party('w', 'STRAIGHT', { signal: 'GREEN' }), b: party('s', 'STRAIGHT', { signal: 'RED' }), expect: 'A' },
  { name: 'Lights: red yields to green', j: lights, a: party('s', 'STRAIGHT', { signal: 'RED' }), b: party('w', 'STRAIGHT', { signal: 'GREEN' }), expect: 'B' },
  {
    name: 'Lights: both green, left turn yields to oncoming traffic',
    j: lights,
    a: party('w', 'LEFT', { signal: 'GREEN' }),
    b: party('e', 'STRAIGHT', { signal: 'GREEN' }),
    expect: 'B',
  },
  {
    name: 'Lights: green arrow light is a protected turn',
    j: lights,
    a: party('w', 'LEFT', { signal: 'GREEN_ARROW' }),
    b: party('e', 'STRAIGHT', { signal: 'GREEN' }),
    expect: 'A',
  },
  {
    name: 'Grünpfeil sign on red yields to the green stream',
    j: lights,
    a: party('s', 'RIGHT', { signal: 'RED' }),
    b: party('w', 'STRAIGHT', { signal: 'GREEN' }),
    expect: 'B',
  },
  {
    name: 'Grünpfeil sign beats another red approach',
    j: lights,
    a: party('s', 'RIGHT', { signal: 'RED' }),
    b: party('n', 'STRAIGHT', { signal: 'RED' }),
    expect: 'A',
  },

  // --- roundabout (§ 8 Abs. 1a) ---
  {
    name: 'Roundabout: circulating traffic has priority',
    j: roundabout,
    a: party('s', 'STRAIGHT'),
    b: party('w', 'STRAIGHT', { inRoundabout: true }),
    expect: 'B',
  },
  {
    name: 'Roundabout: entering vehicle yields even if it is on the right',
    j: roundabout,
    a: party('e', 'STRAIGHT', { inRoundabout: true }),
    b: party('s', 'STRAIGHT'),
    expect: 'A',
  },
  {
    name: 'Roundabout: two circulating vehicles do not conflict',
    j: roundabout,
    a: party('n', 'STRAIGHT', { inRoundabout: true }),
    b: party('w', 'STRAIGHT', { inRoundabout: true }),
    expect: 'EITHER',
  },
  { name: 'Roundabout: two entering vehicles use rechts vor links', j: roundabout, a: party('w', 'STRAIGHT'), b: party('s', 'STRAIGHT'), expect: 'B' },

  // --- leaving a property (§ 10) ---
  { name: 'Driveway: the one leaving the property yields to everyone', j: driveway, a: party('drv', 'RIGHT'), b: party('w', 'STRAIGHT'), expect: 'B' },
  { name: 'Driveway: road traffic keeps priority even from the left', j: driveway, a: party('e', 'STRAIGHT'), b: party('drv', 'LEFT'), expect: 'A' },
  { name: 'Driveway: both leaving a property use rechts vor links', j: driveway, a: party('drv', 'LEFT', { fromProperty: true }), b: party('w', 'STRAIGHT', { fromProperty: true }), expect: 'B' },

  // --- emergency vehicles (§ 38) ---
  {
    name: 'Emergency vehicle with siren beats a green light',
    j: lights,
    a: party('s', 'STRAIGHT', { signal: 'RED', emergency: true }),
    b: party('w', 'STRAIGHT', { signal: 'GREEN' }),
    expect: 'A',
  },
  {
    name: 'Emergency vehicle beats the priority road',
    j: signed,
    a: party('w', 'STRAIGHT'),
    b: party('s', 'STRAIGHT', { emergency: true }),
    expect: 'B',
  },

  // --- trams follow the normal rules ---
  { name: 'Tram on the priority road keeps its priority', j: signed, a: party('n', 'STRAIGHT'), b: party('w', 'STRAIGHT', { tram: true }), expect: 'B' },

  // --- oncoming left turns (§ 9 Abs. 4) ---
  { name: 'Two oncoming left-turners may turn voreinander', j: rvl, a: party('w', 'LEFT'), b: party('e', 'LEFT'), expect: 'EITHER' },
  {
    name: 'Hintereinander layout: oncoming left-turners do conflict',
    j: junction('TRAFFIC_LIGHT', [
      { id: 'w', heading: W },
      { id: 'e', heading: E },
    ], 'HINTEREINANDER'),
    a: party('w', 'LEFT', { signal: 'GREEN' }),
    b: party('e', 'LEFT', { signal: 'GREEN' }),
    expect: 'EITHER',
  },
  {
    name: 'Right turn vs oncoming left-turner: the right turn goes first',
    j: rvl,
    a: party('w', 'RIGHT'),
    b: party('e', 'LEFT'),
    expect: 'A',
  },
];

describe('whoHasPriority', () => {
  for (const c of cases) {
    it(c.name, () => {
      expect(whoHasPriority({ junction: c.j, a: c.a, b: c.b })).toBe(c.expect);
    });
  }

  it('is symmetric: swapping the parties swaps the verdict', () => {
    for (const c of cases) {
      const swapped = whoHasPriority({ junction: c.j, a: c.b, b: c.a });
      const expected = c.expect === 'A' ? 'B' : c.expect === 'B' ? 'A' : c.expect;
      expect(swapped, c.name).toBe(expected);
    }
  });
});

describe('relations and conflicts', () => {
  it('classifies approach relations from the driver seat', () => {
    expect(relationBetween(W, S)).toBe('FROM_RIGHT');
    expect(relationBetween(W, N)).toBe('FROM_LEFT');
    expect(relationBetween(W, E)).toBe('OPPOSITE');
    expect(relationBetween(W, W)).toBe('SAME');
    expect(relationBetween(N, W)).toBe('FROM_RIGHT');
    expect(relationBetween(S, E)).toBe('FROM_RIGHT');
  });

  it('knows which paths actually cross', () => {
    expect(pathsConflict('OPPOSITE', 'STRAIGHT', 'STRAIGHT')).toBe(false);
    expect(pathsConflict('OPPOSITE', 'LEFT', 'STRAIGHT')).toBe(true);
    expect(pathsConflict('OPPOSITE', 'LEFT', 'LEFT')).toBe(false);
    expect(pathsConflict('OPPOSITE', 'LEFT', 'LEFT', 'HINTEREINANDER')).toBe(true);
    expect(pathsConflict('FROM_RIGHT', 'RIGHT', 'STRAIGHT')).toBe(false);
    expect(pathsConflict('FROM_RIGHT', 'STRAIGHT', 'STRAIGHT')).toBe(true);
  });
});

describe('optional flags behave like false when they are missing', () => {
  it('does not hand priority to the other car just because our flags are unset', () => {
    // `a` has no emergency/inRoundabout fields at all, `b` has them set to false.
    const a = { approachId: 'w', manoeuvre: 'STRAIGHT' as const };
    const b = { approachId: 'n', manoeuvre: 'STRAIGHT' as const, emergency: false, inRoundabout: false };
    expect(whoHasPriority({ junction: rvl, a, b })).toBe('A');
    expect(whoHasPriority({ junction: rvl, a: b, b: a })).toBe('B');
    expect(whoHasPriority({ junction: signed, a: { ...a, approachId: 'w' }, b: { ...b, approachId: 's' } })).toBe('A');
  });

  it('keeps the roundabout rule when only one side sets inRoundabout', () => {
    const entering = { approachId: 's', manoeuvre: 'STRAIGHT' as const };
    const circulating = { approachId: 'w', manoeuvre: 'STRAIGHT' as const, inRoundabout: true };
    expect(whoHasPriority({ junction: roundabout, a: entering, b: circulating })).toBe('B');
    expect(whoHasPriority({ junction: roundabout, a: circulating, b: entering })).toBe('A');
  });
});

describe('vehicles still clearing the junction', () => {
  const participant = (approachId: string, manoeuvre: Manoeuvre, inside: boolean) => ({
    id: approachId,
    approachId,
    manoeuvre,
    distanceToLine: inside ? -4 : 20,
    speed: 4,
    inside,
  });

  it('does not blame the driver with priority for a car that is slowly clearing the junction', () => {
    const me = participant('w', 'STRAIGHT', false);
    const slowCarFromTheLeft = participant('n', 'STRAIGHT', true);
    // AI drivers stay cautious and let it out ...
    expect(conflictingWithPriority(rvlJunction, me, [slowCarFromTheLeft]).length).toBe(1);
    // ... but grading must not count it as ignoring right of way.
    expect(
      conflictingWithPriority(rvlJunction, me, [slowCarFromTheLeft], { includeInside: false }).length,
    ).toBe(0);
    expect(occupyingJunction(rvlJunction, me, [slowCarFromTheLeft]).length).toBe(1);
  });

  it('still blames the driver who cuts off a car that had priority', () => {
    const me = participant('w', 'STRAIGHT', false);
    const carFromTheRight = participant('s', 'STRAIGHT', true);
    expect(
      conflictingWithPriority(rvlJunction, me, [carFromTheRight], { includeInside: false }).length,
    ).toBe(1);
  });
});

describe('four-way deadlock', () => {
  it('detects the classic rechts-vor-links deadlock', () => {
    const parties = [party('n', 'STRAIGHT'), party('e', 'STRAIGHT'), party('s', 'STRAIGHT'), party('w', 'STRAIGHT')];
    expect(detectDeadlock(rvl, parties)).toBe('DEADLOCK');
  });

  it('does not see a deadlock when one of them turns right', () => {
    const parties = [party('n', 'RIGHT'), party('e', 'RIGHT'), party('s', 'RIGHT'), party('w', 'RIGHT')];
    expect(detectDeadlock(rvl, parties)).toBe('EITHER');
  });

  it('needs at least three vehicles', () => {
    expect(detectDeadlock(rvl, [party('n', 'STRAIGHT'), party('w', 'STRAIGHT')])).toBe('EITHER');
  });

  it('three cars do not lock: the one with a free right-hand side may go', () => {
    const parties = [party('n', 'STRAIGHT'), party('e', 'STRAIGHT'), party('w', 'STRAIGHT')];
    expect(detectDeadlock(rvl, parties)).toBe('EITHER');
  });

  it('a four-way deadlock dissolves as soon as one driver waves another through', () => {
    const parties = [party('n', 'STRAIGHT'), party('e', 'STRAIGHT'), party('s', 'STRAIGHT'), party('w', 'RIGHT')];
    expect(detectDeadlock(rvl, parties)).toBe('EITHER');
  });
});
