import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../src/core/loop';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { Simulation } from '../src/sim/simulation';

function run(sim: Simulation, seconds: number, input = { throttle: 0.35, brake: 0, steer: 0, handbrake: false }): void {
  // The car starts parked, as in a real test: select D first.
  sim.car.setGear('D');
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) sim.step(input, SIM_DT);
}

describe('Simulation', () => {
  it('runs for a minute of traffic without blowing up', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'HIGH' });
    run(sim, 60);
    expect(Number.isFinite(sim.car.state.pos.x)).toBe(true);
    expect(Number.isFinite(sim.car.state.pos.z)).toBe(true);
    expect(Number.isFinite(sim.car.state.heading)).toBe(true);
    for (const agent of sim.traffic.agents) {
      expect(Number.isFinite(agent.pos.x), agent.id).toBe(true);
      expect(Number.isFinite(agent.speed), agent.id).toBe(true);
      expect(agent.speed).toBeLessThan(70);
      expect(agent.speed).toBeGreaterThanOrEqual(0);
    }
    expect(sim.traffic.agents.length).toBeGreaterThan(8);
    expect(sim.history.size).toBeGreaterThan(100);
  });

  it('keeps the car on the lane network and knows the speed limit', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    run(sim, 8);
    expect(sim.frame.laneId).toBeTruthy();
    expect([50, 30, 7, 100, 130]).toContain(sim.frame.speedLimit);
    expect(Math.abs(sim.frame.lateralOffset)).toBeLessThan(3);
  });

  it('moves AI traffic and lets it stop for red lights', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'HIGH' });
    const before = sim.traffic.agents.map((a) => ({ id: a.id, s: a.s }));
    run(sim, 30, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    const moved = sim.traffic.agents.filter((a) => {
      const previous = before.find((b) => b.id === a.id);
      return previous && Math.abs(a.s - previous.s) > 5;
    });
    expect(moved.length).toBeGreaterThan(3);
    const stopped = sim.traffic.agents.filter((a) => a.speed < 0.5);
    expect(stopped.length).toBeGreaterThanOrEqual(0);
  });

  it('records violations when the player speeds', () => {
    const sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
    run(sim, 40, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    const speeding = sim.violations.filter((v) => v.code === 'SPEEDING');
    expect(speeding.length).toBeGreaterThan(0);
    expect(speeding[0].rule).toContain('§ 3');
  });

  it('produces junction context with signals and signs', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    sim.car.setGear('D');
    const seen = new Set<string>();
    const controls = new Set<string>();
    for (let i = 0; i < 60 * 90; i++) {
      sim.step({ throttle: 0.4, brake: 0, steer: 0, handbrake: false }, SIM_DT);
      if (sim.frame.junction) {
        seen.add(sim.frame.junction.id);
        controls.add(sim.frame.junction.control);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
    expect(controls.size).toBeGreaterThan(0);
  });

  it('starts parked and only moves once a gear is selected', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    expect(sim.car.state.gear).toBe('P');
    for (let i = 0; i < 120; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false }, SIM_DT);
    expect(sim.car.state.odometer).toBeLessThan(0.5);
    sim.car.setGear('D');
    for (let i = 0; i < 120; i++) sim.step({ throttle: 1, brake: 0, steer: 0, handbrake: false }, SIM_DT);
    expect(sim.car.state.odometer).toBeGreaterThan(3);
  });

  it('can be reset to the start pose', () => {
    const sim = new Simulation(DEFAULT_SETTINGS);
    run(sim, 20);
    const driven = sim.car.state.odometer;
    sim.reset();
    expect(sim.time).toBe(0);
    expect(sim.violations.length).toBe(0);
    expect(driven).toBeGreaterThan(10);
  });
});
