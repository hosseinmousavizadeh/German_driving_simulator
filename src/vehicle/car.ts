import { type Vec2, clamp, dirOf, kmh } from '../core/math';
import type { IndicatorState } from '../rules/types';

export type Gear = 'P' | 'R' | 'N' | 'D';

export interface CarInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
  handbrake: boolean;
}

export interface CarParams {
  wheelbase: number;
  mass: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  rollingResistance: number;
  dragCoefficient: number;
  maxSteerAngle: number;
  steerRate: number;
  maxSpeed: number;
  maxReverseSpeed: number;
  /** Automatics creep forward when you lift off the brake. */
  creepForce: number;
}

export const DEFAULT_PARAMS: CarParams = {
  wheelbase: 2.64,
  mass: 1420,
  maxEngineForce: 7200,
  maxBrakeForce: 12800,
  rollingResistance: 220,
  dragCoefficient: 0.42,
  maxSteerAngle: 0.56,
  steerRate: 2.9,
  maxSpeed: 61,
  maxReverseSpeed: 8,
  creepForce: 900,
};

export interface CarState {
  pos: Vec2;
  heading: number;
  /** Signed forward speed in m/s. */
  speed: number;
  steerAngle: number;
  acceleration: number;
  gear: Gear;
  indicator: IndicatorState;
  brakeLights: boolean;
  handbrake: boolean;
  /** Distance travelled in metres. */
  odometer: number;
}

/**
 * Kinematic bicycle model with simple longitudinal dynamics (RULES-independent).
 * No physics engine: forces in, position out, deterministic at a fixed time step.
 */
export class Car {
  readonly params: CarParams;
  state: CarState;
  /** Accumulated heading change while the indicator is on, for auto-cancel. */
  private indicatorTurn = 0;
  private wetRoad = false;

  constructor(start: { pos: Vec2; heading: number }, params: Partial<CarParams> = {}) {
    this.params = { ...DEFAULT_PARAMS, ...params };
    this.state = {
      pos: { ...start.pos },
      heading: start.heading,
      speed: 0,
      steerAngle: 0,
      acceleration: 0,
      gear: 'P',
      indicator: 'OFF',
      brakeLights: false,
      handbrake: true,
      odometer: 0,
    };
  }

  setWet(wet: boolean): void {
    this.wetRoad = wet;
  }

  get speedKmh(): number {
    return kmh(Math.abs(this.state.speed));
  }

  get forward(): Vec2 {
    return dirOf(this.state.heading);
  }

  setGear(gear: Gear): boolean {
    // Changing between D and R is only allowed at a standstill, as in a real automatic.
    if (gear !== this.state.gear && Math.abs(this.state.speed) > 0.5) return false;
    this.state.gear = gear;
    if (gear === 'P') this.state.handbrake = true;
    if (gear === 'D' || gear === 'R') this.state.handbrake = false;
    return true;
  }

  setIndicator(indicator: IndicatorState): void {
    if (this.state.indicator !== indicator) this.indicatorTurn = 0;
    this.state.indicator = indicator;
  }

  toggleIndicator(side: 'LEFT' | 'RIGHT'): void {
    this.setIndicator(this.state.indicator === side ? 'OFF' : side);
  }

  /** Speed-dependent steering limit: full lock when parking, calm steering at speed. */
  maxSteerAt(speed: number): number {
    const factor = 1 - 0.62 * clamp(Math.abs(speed) / 30, 0, 1);
    return this.params.maxSteerAngle * factor;
  }

  step(input: CarInput, dt: number): void {
    const p = this.params;
    const s = this.state;
    const gearSign = s.gear === 'D' ? 1 : s.gear === 'R' ? -1 : 0;

    // --- steering ---
    const limit = this.maxSteerAt(s.speed);
    const target = clamp(input.steer, -1, 1) * limit;
    const rate = p.steerRate * (Math.abs(target) < 0.01 ? 1.6 : 1);
    const delta = clamp(target - s.steerAngle, -rate * dt, rate * dt);
    s.steerAngle = clamp(s.steerAngle + delta, -limit, limit);

    // --- longitudinal ---
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const speed = s.speed;
    let force = 0;
    if (gearSign !== 0) {
      const powerFade = 1 - 0.55 * clamp(Math.abs(speed) / p.maxSpeed, 0, 1);
      force += gearSign * throttle * p.maxEngineForce * powerFade;
      if (throttle < 0.02 && brake < 0.02 && !input.handbrake && Math.abs(speed) < 3) {
        force += gearSign * p.creepForce;
      }
    }
    // Rolling resistance and drag always oppose the motion.
    const dir = Math.sign(speed);
    force -= dir * p.rollingResistance;
    force -= dir * p.dragCoefficient * speed * speed;
    // Engine braking when coasting.
    if (throttle < 0.02 && gearSign !== 0) force -= dir * 420;

    const grip = this.wetRoad ? 0.78 : 1;
    const brakeForce = (brake * p.maxBrakeForce + (input.handbrake ? 7000 : 0)) * grip;
    if (Math.abs(speed) > 0.08) {
      force -= dir * brakeForce;
    } else if (brake > 0.02 || input.handbrake || gearSign === 0) {
      s.speed = 0;
      force = Math.abs(force) > brakeForce ? force : 0;
    }

    const accel = force / p.mass;
    let next = s.speed + accel * dt;
    // Brakes must not drag the car backwards.
    if (Math.abs(speed) > 0.08 && Math.sign(next) !== Math.sign(speed) && brake > 0.02) next = 0;
    if (s.gear === 'D') next = clamp(next, -1.2, p.maxSpeed);
    else if (s.gear === 'R') next = clamp(next, -p.maxReverseSpeed, 1.2);
    else next = clamp(next, -0.5, 0.5);
    s.acceleration = (next - s.speed) / dt;
    s.speed = next;
    s.brakeLights = brake > 0.05 || (s.acceleration < -1.6 && Math.abs(s.speed) > 0.5);

    // --- kinematic bicycle ---
    const omega = (s.speed / p.wheelbase) * Math.tan(s.steerAngle);
    const headingBefore = s.heading;
    s.heading += omega * dt;
    const forward = dirOf(s.heading);
    s.pos = { x: s.pos.x + forward.x * s.speed * dt, z: s.pos.z + forward.z * s.speed * dt };
    s.odometer += Math.abs(s.speed) * dt;
    s.handbrake = input.handbrake || s.gear === 'P';

    // --- indicator auto-cancel after the turn is done ---
    if (s.indicator === 'LEFT' || s.indicator === 'RIGHT') {
      const change = s.heading - headingBefore;
      const signed = s.indicator === 'LEFT' ? -change : change;
      this.indicatorTurn += signed;
      if (this.indicatorTurn > 0.95 && Math.abs(omega) < 0.06) {
        s.indicator = 'OFF';
        this.indicatorTurn = 0;
      }
      if (this.indicatorTurn < -0.5) this.indicatorTurn = 0;
    }
  }

  /** Teleports the car and resets the trip meter, e.g. when a drill starts. */
  placeAt(pos: Vec2, heading: number, gear: Gear = 'D'): void {
    this.state.pos = { ...pos };
    this.state.odometer = 0;
    this.state.heading = heading;
    this.state.speed = 0;
    this.state.steerAngle = 0;
    this.state.acceleration = 0;
    this.state.indicator = 'OFF';
    this.state.gear = gear;
    this.state.handbrake = gear === 'P';
    this.indicatorTurn = 0;
  }
}

/** Corner points of the car body, used for collisions and parking checks. */
export const CAR_LENGTH = 4.42;
export const CAR_WIDTH = 1.82;

export function carCorners(pos: Vec2, heading: number, length = CAR_LENGTH, width = CAR_WIDTH): Vec2[] {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const hl = length / 2;
  const hw = width / 2;
  return [
    { x: pos.x + cos * hl - sin * hw, z: pos.z + sin * hl + cos * hw },
    { x: pos.x + cos * hl + sin * hw, z: pos.z + sin * hl - cos * hw },
    { x: pos.x - cos * hl + sin * hw, z: pos.z - sin * hl - cos * hw },
    { x: pos.x - cos * hl - sin * hw, z: pos.z - sin * hl + cos * hw },
  ];
}
