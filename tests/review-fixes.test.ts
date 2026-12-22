// Regression tests for the bugs found in the code review of December 2026.
import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../src/core/loop';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { ExamSession } from '../src/exam/exam';
import { ViolationDetector } from '../src/rules/violations';
import type { EgoFrame, JunctionFrame, PriorityJunctionView, ViolationCode } from '../src/rules/types';
import { Simulation } from '../src/sim/simulation';
import { dirOf } from '../src/core/math';

const view: PriorityJunctionView = {
  id: 'j',
  control: 'PRIORITY_SIGNED',
  oppositeLeftTurn: 'VOREINANDER',
  approaches: [
    { id: 'w', heading: 0, sign: 'GIVE_WAY' },
    { id: 'n', heading: Math.PI / 2, sign: 'PRIORITY' },
    { id: 'e', heading: Math.PI, sign: 'GIVE_WAY' },
    { id: 's', heading: -Math.PI / 2, sign: 'PRIORITY' },
  ],
};

const LOOKED = (t: number) => ({ mirrorLeft: t, mirrorInterior: t, mirrorRight: t, shoulderLeft: t, shoulderRight: t });

function frame(time: number, patch: Partial<EgoFrame> = {}): EgoFrame {
  return {
    time,
    pos: { x: 0, z: 0 },
    heading: 0,
    speed: 8,
    speedKmh: 28.8,
    acceleration: 0,
    indicator: 'OFF',
    zone: 'INNERORTS',
    speedLimit: 50,
    lateralOffset: 0,
    wrongWay: false,
    overtakingOnRight: false,
    onTramTrack: false,
    observation: LOOKED(-99),
    ...patch,
  };
}

function junction(patch: Partial<JunctionFrame> = {}): JunctionFrame {
  return {
    id: 'j',
    control: 'PRIORITY_SIGNED',
    approachId: 'w',
    manoeuvre: 'STRAIGHT',
    distance: 40,
    signal: 'OFF',
    sign: 'GIVE_WAY',
    greenArrowSign: false,
    zebra: false,
    bikeLaneOnRight: false,
    tramTracks: false,
    conflicts: [],
    inside: false,
    exitBlocked: false,
    junctionView: view,
    ...patch,
  };
}

/** 60 Hz drive along x, from `fromX` to `toX`, feeding one patch per frame. */
function drive(
  detector: ViolationDetector,
  fromX: number,
  toX: number,
  speed: number,
  patch: (x: number, t: number) => Partial<EgoFrame>,
  startTime = 10,
): ViolationCode[] {
  const codes: ViolationCode[] = [];
  let t = startTime;
  for (let x = fromX; x <= toX; x += speed * SIM_DT) {
    const f = frame(t, { pos: { x, z: 0 }, speed, speedKmh: speed * 3.6, ...patch(x, t) });
    for (const v of detector.update(f)) codes.push(v.code);
    t += SIM_DT;
  }
  return codes;
}

const count = (codes: ViolationCode[], code: ViolationCode) => codes.filter((c) => c === code).length;

describe('review fixes: one report per event', () => {
  it('reports a zebra crossing once, not once per metre driven over it', () => {
    const codes = drive(new ViolationDetector(), -40, 20, 6, (x) => ({
      zebraAhead: { id: 'z1', distance: -x, pedestrianOn: true, pedestrianWaiting: false, pedestrianHadToStop: false },
    }));
    expect(count(codes, 'ZEBRA_NOT_YIELDED')).toBe(1);
  });

  it('reports two different zebra crossings separately', () => {
    const detector = new ViolationDetector();
    const first = drive(detector, -40, 10, 6, (x) => ({
      zebraAhead: { id: 'z1', distance: -x, pedestrianOn: true, pedestrianWaiting: false, pedestrianHadToStop: false },
    }));
    const second = drive(detector, 10, 60, 6, (x) => ({
      zebraAhead: { id: 'z2', distance: 50 - x, pedestrianOn: true, pedestrianWaiting: false, pedestrianHadToStop: false },
    }), 30);
    expect(count(first, 'ZEBRA_NOT_YIELDED')).toBe(1);
    expect(count(second, 'ZEBRA_NOT_YIELDED')).toBe(1);
  });

  it('reports a bus with hazard lights once per pass, and every bus on the same street', () => {
    const detector = new ViolationDetector();
    const a = drive(detector, -30, 20, 8, (x) => ({
      stopAhead: { id: 'bus1', distance: -x, kind: 'BUS_HAZARD', sameDirection: true },
    }));
    const b = drive(detector, -30, 20, 8, (x) => ({
      stopAhead: { id: 'bus2', distance: -x, kind: 'BUS_HAZARD', sameDirection: true },
    }), 40);
    expect(count(a, 'BUS_HAZARD')).toBe(1);
    expect(count(b, 'BUS_HAZARD')).toBe(1);
  });

  it('reports overtaking on the right once per manoeuvre, not every frame', () => {
    const codes = drive(new ViolationDetector(), 0, 100, 25, () => ({ overtakingOnRight: true, zone: 'AUTOBAHN', speedLimit: 130 }));
    expect(count(codes, 'OVERTAKE_RIGHT')).toBe(1);
  });
});

describe('review fixes: junction passes', () => {
  it('keeps the stop-sign history when the approach spans a 120 s boundary', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    let t = 115.5;
    const sample = (distance: number, speed: number) => {
      const f = frame(t, { speed, junction: junction({ sign: 'STOP', distance }) });
      for (const v of detector.update(f)) codes.push(v.code);
      t += 0.25;
    };
    for (let d = 20; d > 3; d -= 2) sample(d, 4);
    for (let i = 0; i < 8; i++) sample(3, 0); // full stop at the line until ~t=119
    for (let d = 3; d > -12; d -= 1) sample(d, 3); // pull away across t=120
    expect(t).toBeGreaterThan(121);
    expect(codes).not.toContain('STOP_SIGN_ROLLING');
  });

  it('accepts going through amber when a normal stop was no longer possible', () => {
    // 50 km/h, light turns amber 20 m before the line: stopping needs ~38 m.
    const codes = drive(new ViolationDetector(), -60, 10, 13.9, (x) => ({
      junction: junction({ control: 'TRAFFIC_LIGHT', sign: 'NONE', signal: -x > 20 ? 'GREEN' : 'AMBER', distance: -x }),
    }));
    expect(codes).not.toContain('AMBER_LIGHT');
  });

  it('still reports amber when there was plenty of room to stop', () => {
    const codes = drive(new ViolationDetector(), -60, 10, 8, (x) => ({
      junction: junction({ control: 'TRAFFIC_LIGHT', sign: 'NONE', signal: -x > 55 ? 'GREEN' : 'AMBER', distance: -x }),
    }));
    expect(codes).toContain('AMBER_LIGHT');
  });

  it('accepts an indicator set 35 m early even if that is under 3 s (RULES.md §4)', () => {
    const codes = drive(new ViolationDetector(), -60, 10, 14, (x, t) => ({
      indicator: -x < 35 ? 'RIGHT' : 'OFF',
      lateralOffset: -0.3,
      observation: LOOKED(t),
      junction: junction({ manoeuvre: 'RIGHT', distance: -x }),
    }));
    expect(codes).not.toContain('INDICATOR_LATE');
  });

  it('reports an indicator set 2 s and 16 m before the turn as late', () => {
    const codes = drive(new ViolationDetector(), -60, 10, 8, (x, t) => ({
      indicator: -x < 16 ? 'RIGHT' : 'OFF',
      observation: LOOKED(t),
      junction: junction({ manoeuvre: 'RIGHT', distance: -x }),
    }));
    expect(codes).toContain('INDICATOR_LATE');
  });

  it('lets the player proceed after waiting out a rechts-vor-links deadlock', () => {
    const rvl: PriorityJunctionView = { ...view, control: 'RIGHT_BEFORE_LEFT', approaches: view.approaches.map((a) => ({ ...a, sign: 'NONE' })) };
    const stuck = { id: 'b', kind: 'CAR' as const, approachId: 's', manoeuvre: 'STRAIGHT' as const, timeToConflict: 0.5, distance: 1, speed: 0, braking: false };
    const run = (waitSeconds: number): ViolationCode[] => {
      const detector = new ViolationDetector();
      const codes: ViolationCode[] = [];
      let t = 0;
      const step = (distance: number, speed: number) => {
        const f = frame(t, {
          speed,
          junction: junction({ control: 'RIGHT_BEFORE_LEFT', sign: 'NONE', junctionView: rvl, distance, conflicts: [stuck] }),
        });
        for (const v of detector.update(f)) codes.push(v.code);
        t += 0.1;
      };
      for (let d = 30; d > 2; d -= 1) step(d, 5);
      for (let i = 0; i < waitSeconds * 10; i++) step(2, 0);
      for (let d = 2; d > -10; d -= 0.5) step(d, 2);
      return codes;
    };
    expect(run(0)).toContain('RIGHT_BEFORE_LEFT');
    expect(run(7)).not.toContain('RIGHT_BEFORE_LEFT');
  });

  it('does not demand an indicator when entering a roundabout, but flags indicating left', () => {
    const roundabout = { control: 'ROUNDABOUT' as const, sign: 'GIVE_WAY' as const, manoeuvre: 'RIGHT' as const };
    const quiet = drive(new ViolationDetector(), -40, 10, 6, (x, t) => ({ observation: LOOKED(t), junction: junction({ ...roundabout, distance: -x }) }));
    expect(quiet).not.toContain('INDICATOR_MISSING');
    const left = drive(new ViolationDetector(), -40, 10, 6, (x, t) => ({
      indicator: 'LEFT',
      observation: LOOKED(t),
      junction: junction({ ...roundabout, distance: -x }),
    }));
    expect(left).toContain('INDICATOR_WRONG');
  });
});

describe('review fixes: state and cooldowns', () => {
  it('reset() clears the collision cooldown so a restarted clock still reports collisions', () => {
    const detector = new ViolationDetector();
    detector.update(frame(500, { collision: { otherId: 'x', impactSpeed: 5 } }));
    detector.reset();
    const codes = detector.update(frame(10, { collision: { otherId: 'y', impactSpeed: 5 } })).map((v) => v.code);
    expect(codes).toContain('COLLISION');
  });

  it('starts a new emergency-vehicle episode after the driver made way', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let t = 0; t < 20; t += 0.1) {
      const madeWay = t < 15; // made way for 15 s, then pulled back into the lane
      for (const v of detector.update(frame(t, { emergency: { distance: 30, behind: true, madeWay } }))) codes.push(v.code);
    }
    // Only 5 s without making way: an ERROR at most, never an instant SERIOUS.
    const detectorSevere = new ViolationDetector();
    const severities: string[] = [];
    for (let t = 0; t < 20; t += 0.1) {
      const madeWay = t < 15;
      for (const v of detectorSevere.update(frame(t, { emergency: { distance: 30, behind: true, madeWay } }))) severities.push(v.severity);
    }
    expect(severities).not.toContain('SERIOUS');
    expect(codes).toContain('EMERGENCY_VEHICLE');
  });
});

describe('review fixes: simulation', () => {
  it('reports the lateral offset with positive = left, as EgoFrame documents', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    // The car starts parked at the right-hand kerb.
    expect(sim.frame.lateralOffset).toBeLessThan(-0.5);
  });

  it('detects hitting a pedestrian with the front bumper', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
    sim.traffic.reset();
    const car = sim.car.state;
    const front = dirOf(car.heading);
    sim.pedestrians.reset();
    sim.pedestrians.pedestrians.push({
      id: 'p-test',
      pos: { x: car.pos.x + front.x * 2.0, z: car.pos.z + front.z * 2.0 },
      heading: 0,
      speed: 0,
      from: car.pos,
      to: car.pos,
      progress: 0,
      state: 'WAITING',
      crossingId: sim.pedestrians.crossings[0].id,
      child: false,
      waitUntil: 1e9,
      hadToStop: false,
      phase: 0,
    });
    sim.pedestrians.spawning = false;
    sim.step({ throttle: 0, brake: 0, steer: 0, handbrake: false }, SIM_DT);
    expect(sim.violations.map((v) => v.code)).toContain('COLLISION');
  });

  it('does not count cars waiting at their own stop line as a blocked exit', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
    sim.traffic.reset();
    const lane = [...sim.world.graph.lanes.values()].find((l) => l.kind === 'CAR' && l.length > 30)!;
    const agent = sim.traffic.spawnOnLane('CAR', lane.id, 10, { speed: 0 })!;
    const opposite = agent.heading + Math.PI;
    expect(sim.traffic.exitBlocked(agent.pos, opposite)).toBe(false);
    expect(sim.traffic.exitBlocked(agent.pos, agent.heading)).toBe(true);
  });

  it('ignores oncoming cyclists for the 1.5 m overtaking distance', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
    sim.traffic.reset();
    const lane = [...sim.world.graph.lanes.values()].find((l) => l.kind === 'CAR' && l.length > 30)!;
    const bike = sim.traffic.spawnOnLane('BIKE', lane.id, 10)!;
    const besideOncoming = sim.traffic.cyclistBeside(bike.pos, bike.heading + Math.PI, 0.9);
    const besideSameWay = sim.traffic.cyclistBeside(bike.pos, bike.heading, 0.9);
    expect(besideOncoming).toBeUndefined();
    expect(besideSameWay).toBeDefined();
  });

  it('reset() restarts the intervention cooldown together with the clock', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    sim.time = 400;
    sim.interventionCooldown = 406;
    sim.reset();
    expect(sim.interventionCooldown).toBe(0);
  });
});

describe('review fixes: exam', () => {
  it('does not command an emergency stop while the car is standing (e.g. at a red light)', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, voice: false });
    const exam = new ExamSession(sim, { ...DEFAULT_SETTINGS, voice: false }, { cityMinutes: 0, manoeuvres: ['EMERGENCY_STOP'] });
    exam.phase = 'CITY';
    for (let i = 0; i < 300; i++) {
      sim.step({ throttle: 0, brake: 1, steer: 0, handbrake: false }, SIM_DT);
      exam.update(SIM_DT);
    }
    expect(exam.phase).toBe('CITY');
    expect(exam.results).toEqual([]);
  });

  it('does not end the exam when the car stops in the middle of the lane', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, voice: false });
    const exam = new ExamSession(sim, { ...DEFAULT_SETTINGS, voice: false }, { cityMinutes: 0, manoeuvres: [] });
    exam.phase = 'PULL_OVER';
    sim.frame = { ...sim.frame, lateralOffset: 0, speed: 0 };
    sim.car.state.speed = 0;
    for (let i = 0; i < 200; i++) exam.update(SIM_DT);
    expect(exam.phase).toBe('PULL_OVER');
    sim.frame = { ...sim.frame, lateralOffset: -0.8, junction: undefined };
    for (let i = 0; i < 200; i++) exam.update(SIM_DT);
    expect(exam.phase).toBe('DONE');
  });
});
