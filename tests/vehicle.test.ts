import { describe, expect, it } from 'vitest';
import { Car } from '../src/vehicle/car';
import { ObservationTracker } from '../src/observation/tracker';
import { SIM_DT } from '../src/core/loop';

function drive(car: Car, seconds: number, input: Partial<Parameters<Car['step']>[0]> = {}): void {
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    car.step({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...input }, SIM_DT);
  }
}

describe('Car', () => {
  it('accelerates to 50 km/h in a plausible time', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    let time = 0;
    while (car.speedKmh < 50 && time < 20) {
      car.step({ throttle: 1, brake: 0, steer: 0, handbrake: false }, SIM_DT);
      time += SIM_DT;
    }
    expect(time).toBeGreaterThan(2);
    expect(time).toBeLessThan(9);
  });

  it('stops from 50 km/h within a plausible braking distance', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    while (car.speedKmh < 50) car.step({ throttle: 1, brake: 0, steer: 0, handbrake: false }, SIM_DT);
    const start = car.state.odometer;
    expect(car.speedKmh).toBeGreaterThanOrEqual(50);
    while (Math.abs(car.state.speed) > 0.1) {
      car.step({ throttle: 0, brake: 1, steer: 0, handbrake: false }, SIM_DT);
    }
    // A real car needs roughly 15 m of pure braking from 50 km/h.
    const distance = car.state.odometer - start;
    expect(distance).toBeGreaterThan(8);
    expect(distance).toBeLessThan(25);
  });

  it('has a sane top speed', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    drive(car, 90, { throttle: 1 });
    expect(car.speedKmh).toBeGreaterThan(120);
    expect(car.speedKmh).toBeLessThan(230);
  });

  it('reverses slowly and only after selecting R at a standstill', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    drive(car, 5, { throttle: 1 });
    expect(car.setGear('R')).toBe(false);
    drive(car, 8, { brake: 1 });
    expect(car.setGear('R')).toBe(true);
    drive(car, 6, { throttle: 1 });
    expect(car.state.speed).toBeLessThan(0);
    expect(car.speedKmh).toBeLessThan(35);
  });

  it('creeps forward like an automatic when the brake is released', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    drive(car, 2);
    expect(car.speedKmh).toBeGreaterThan(1);
    expect(car.speedKmh).toBeLessThan(14);
  });

  it('turns left with negative steering and keeps the wheelbase geometry', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    drive(car, 4, { throttle: 0.4 });
    const before = car.state.heading;
    drive(car, 2, { throttle: 0.3, steer: -1 });
    expect(car.state.heading).toBeLessThan(before);
  });

  it('steers less at speed than when parking', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    expect(car.maxSteerAt(0)).toBeGreaterThan(car.maxSteerAt(25));
  });

  it('cancels the indicator after a completed turn', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    car.setGear('D');
    car.toggleIndicator('RIGHT');
    expect(car.state.indicator).toBe('RIGHT');
    drive(car, 4, { throttle: 0.5 });
    drive(car, 2.2, { throttle: 0.3, steer: 1 });
    drive(car, 1.5, { throttle: 0.3 });
    expect(car.state.indicator).toBe('OFF');
  });

  it('stays still in P', () => {
    const car = new Car({ pos: { x: 0, z: 0 }, heading: 0 });
    drive(car, 3, { throttle: 1 });
    expect(car.speedKmh).toBeLessThan(1);
  });
});

describe('ObservationTracker', () => {
  it('answers lookedAt queries within a time window', () => {
    const tracker = new ObservationTracker();
    tracker.shoulderCheck('RIGHT', 10);
    expect(tracker.lookedAt('SHOULDER_RIGHT', 3, 11)).toBe(true);
    expect(tracker.lookedAt('SHOULDER_RIGHT', 3, 14)).toBe(false);
    expect(tracker.lookedAt('SHOULDER_LEFT', 3, 11)).toBe(false);
  });

  it('records mirror looks and exposes timestamps', () => {
    const tracker = new ObservationTracker();
    tracker.mirrorCheck('INTERIOR', 5);
    tracker.mirrorCheck('LEFT', 6);
    expect(tracker.lookedAtAnyMirror(2, 6.5)).toBe(true);
    const stamps = tracker.timestamps();
    expect(stamps.mirrorInterior).toBe(5);
    expect(stamps.mirrorLeft).toBe(6);
    expect(stamps.shoulderRight).toBeLessThan(0);
  });

  it('counts a big free-look yaw as a shoulder check', () => {
    const tracker = new ObservationTracker();
    tracker.freeLook(-1.6, 3);
    expect(tracker.lookedAt('SHOULDER_LEFT', 1, 3.2)).toBe(true);
  });

  it('animates the head back to centre', () => {
    const tracker = new ObservationTracker();
    tracker.shoulderCheck('LEFT', 1);
    for (let t = 1; t < 1.5; t += SIM_DT) tracker.update(SIM_DT, t);
    expect(tracker.headYaw).toBeLessThan(-1);
    for (let t = 1.5; t < 3; t += SIM_DT) tracker.update(SIM_DT, t);
    expect(Math.abs(tracker.headYaw)).toBeLessThan(0.05);
  });

  it('keeps the recent log newest first', () => {
    const tracker = new ObservationTracker();
    tracker.mirrorCheck('LEFT', 1);
    tracker.shoulderCheck('LEFT', 2);
    expect(tracker.recent(2)[0].kind).toBe('SHOULDER_LEFT');
  });
});
