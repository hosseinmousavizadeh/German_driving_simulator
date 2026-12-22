import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../src/core/loop';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { DrillSession, drillById } from '../src/scenarios/drills';
import { Simulation } from '../src/sim/simulation';
import type { ViolationCode } from '../src/rules/types';

type Policy = 'RECKLESS' | 'CAREFUL';

/**
 * Drives a drill with a scripted policy. The careful policy only uses information the
 * HUD and the 3D view give a human player: right-of-way conflicts, signals, signs,
 * pedestrians and hazards ahead.
 */
function drive(drillId: string, policy: Policy): { state: string; codes: ViolationCode[]; message: string } {
  const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
  const drill = drillById(drillId);
  if (!drill) throw new Error(`unknown drill ${drillId}`);
  const session = new DrillSession(sim, drill);
  session.start();
  const maxSteps = Math.round((drill.seconds + 4) / SIM_DT);
  for (let step = 0; step < maxSteps && session.state === 'RUNNING'; step++) {
    const frame = sim.frame;
    let target = 26;
    let brake = 0;
    if (policy === 'CAREFUL') {
      const junction = frame.junction;
      if (junction && junction.distance < 45 && junction.distance > -2) {
        const mustStop =
          junction.conflicts.length > 0 ||
          (junction.occupied ?? 0) > 0 ||
          junction.signal === 'RED' ||
          junction.signal === 'RED_AMBER' ||
          junction.sign === 'STOP' ||
          junction.greenArrowSign;
        target = mustStop ? 0 : 18;
      }
      if (frame.zebraAhead && frame.zebraAhead.distance > -1 && frame.zebraAhead.distance < 30) {
        if (frame.zebraAhead.pedestrianOn || frame.zebraAhead.pedestrianWaiting) target = 0;
      }
      if (frame.stopAhead && frame.stopAhead.distance > -8 && frame.stopAhead.distance < 25) target = 5;
      if (frame.levelCrossing?.closed && frame.levelCrossing.distance > 2) target = 0;
      if (frame.hazardAhead && frame.hazardAhead.distance < 30) target = 0;
      if (step % 90 === 0) {
        for (const side of ['LEFT', 'RIGHT'] as const) {
          sim.observation.shoulderCheck(side, sim.time);
          sim.observation.mirrorCheck(side, sim.time);
        }
        sim.observation.mirrorCheck('INTERIOR', sim.time);
      }
      if (frame.junction && frame.junction.distance < 60 && frame.junction.manoeuvre !== 'STRAIGHT') {
        sim.car.setIndicator(frame.junction.manoeuvre === 'LEFT' ? 'LEFT' : 'RIGHT');
      }
      if (frame.speedKmh > target + 2) brake = frame.speedKmh > target + 10 ? 0.7 : 0.3;
    } else if (frame.speedKmh > target + 6) {
      brake = 0.3;
    }
    const throttle = frame.speedKmh < target ? 0.5 : 0;
    sim.step({ throttle, brake, steer: 0, handbrake: false }, SIM_DT);
    session.update(SIM_DT);
  }
  return {
    state: session.state,
    codes: [...new Set(sim.violations.map((v) => v.code))],
    message: session.message,
  };
}

describe('driving through the drills end to end', () => {
  const expectations: { drill: string; reckless: ViolationCode; careful?: boolean }[] = [
    { drill: 'rvl_right', reckless: 'RIGHT_BEFORE_LEFT' },
    { drill: 'rvl_left_turn', reckless: 'RIGHT_BEFORE_LEFT' },
    { drill: 'bent_minor', reckless: 'RIGHT_OF_WAY' },
    { drill: 'green_arrow', reckless: 'RED_LIGHT' },
    { drill: 'roundabout', reckless: 'ROUNDABOUT_ENTRY' },
    { drill: 'zebra', reckless: 'ZEBRA_NOT_YIELDED' },
    { drill: 'level_crossing', reckless: 'LEVEL_CROSSING' },
  ];

  for (const expectation of expectations) {
    it(`${expectation.drill}: driving straight through reports ${expectation.reckless}`, () => {
      const result = drive(expectation.drill, 'RECKLESS');
      expect(result.codes, result.message).toContain(expectation.reckless);
      expect(result.state).toBe('FAILED');
    });

    it(`${expectation.drill}: yielding and observing passes the drill`, () => {
      const result = drive(expectation.drill, 'CAREFUL');
      expect(result.state, `${result.state}: ${result.message} [${result.codes.join(',')}]`).toBe('PASSED');
      for (const code of result.codes) {
        expect(drillById(expectation.drill)!.watch, `unexpected ${code}`).not.toContain(code);
      }
    });
  }

  it('does not invent right-of-way violations when the player has priority', () => {
    // A slow car crosses from the left while the player comes from the right-hand side:
    // the player has priority and must not be blamed for it (regression).
    const result = drive('rvl_left', 'CAREFUL');
    expect(result.codes).not.toContain('RIGHT_BEFORE_LEFT');
    expect(result.codes).not.toContain('RIGHT_OF_WAY');
    expect(result.state).toBe('PASSED');
  });

  it('keeps scripted drills free of random traffic', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'HIGH' });
    const session = new DrillSession(sim, drillById('rvl_right')!);
    session.start();
    for (let i = 0; i < 60 * 20; i++) {
      sim.step({ throttle: 0, brake: 1, steer: 0, handbrake: true }, SIM_DT);
      session.update(SIM_DT);
    }
    expect(sim.traffic.agents.length).toBeLessThanOrEqual(2);
    expect(sim.pedestrians.pedestrians.length).toBe(0);
  });
});
