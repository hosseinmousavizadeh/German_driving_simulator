import { clamp } from '../core/math';

export type ControlAction =
  | 'INDICATOR_LEFT'
  | 'INDICATOR_RIGHT'
  | 'HAZARD'
  | 'GEAR_TOGGLE'
  | 'GEAR_P'
  | 'GEAR_N'
  | 'SHOULDER_LEFT'
  | 'SHOULDER_RIGHT'
  | 'MIRROR_LEFT'
  | 'MIRROR_INTERIOR'
  | 'MIRROR_RIGHT'
  | 'CAMERA'
  | 'MAP'
  | 'HELP'
  | 'PAUSE'
  | 'RESET'
  | 'HORN'
  | 'DEBUG'
  | 'MENU'
  | 'REPLAY'
  | 'CONTINUE';

const KEY_ACTIONS: Record<string, ControlAction> = {
  comma: 'INDICATOR_LEFT',
  period: 'INDICATOR_RIGHT',
  keyh: 'HAZARD',
  keyq: 'SHOULDER_LEFT',
  keye: 'SHOULDER_RIGHT',
  digit1: 'MIRROR_LEFT',
  digit2: 'MIRROR_INTERIOR',
  digit3: 'MIRROR_RIGHT',
  keyc: 'CAMERA',
  keym: 'MAP',
  f1: 'HELP',
  keyp: 'PAUSE',
  keyg: 'GEAR_TOGGLE',
  keyn: 'GEAR_N',
  keyx: 'GEAR_P',
  keyb: 'HORN',
  f3: 'DEBUG',
  escape: 'MENU',
  keyt: 'REPLAY',
  enter: 'CONTINUE',
  backspace: 'RESET',
};

export interface AxisState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

/**
 * Keyboard (and optional gamepad / steering wheel) input.
 * Steering is smoothed here so the car is easy to control with digital keys.
 */
export class Controls {
  private held = new Set<string>();
  private listeners = new Set<(action: ControlAction) => void>();
  private steerSmooth = 0;
  private detach: (() => void)[] = [];
  gamepadIndex: number | null = null;
  sensitivity = 1;

  attach(target: Window = window): void {
    const down = (e: KeyboardEvent): void => {
      const code = e.code.toLowerCase();
      if (e.repeat) {
        if (DRIVING_KEYS.has(code)) e.preventDefault();
        return;
      }
      this.held.add(code);
      const action = KEY_ACTIONS[code];
      if (action) {
        for (const listener of this.listeners) listener(action);
      }
      if (DRIVING_KEYS.has(code) || action) e.preventDefault();
    };
    const up = (e: KeyboardEvent): void => {
      this.held.delete(e.code.toLowerCase());
    };
    const blur = (): void => this.held.clear();
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('blur', blur);
    this.detach.push(() => {
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      target.removeEventListener('blur', blur);
    });
  }

  dispose(): void {
    for (const fn of this.detach) fn();
    this.detach = [];
    this.listeners.clear();
  }

  onAction(listener: (action: ControlAction) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isHeld(code: string): boolean {
    return this.held.has(code);
  }

  /** Reads keyboard and gamepad into smooth axes. */
  sample(dt: number): AxisState {
    const keyThrottle = this.isHeld('keyw') || this.isHeld('arrowup') ? 1 : 0;
    const keyBrake = this.isHeld('keys') || this.isHeld('arrowdown') ? 1 : 0;
    let steerTarget = 0;
    if (this.isHeld('keya') || this.isHeld('arrowleft')) steerTarget -= 1;
    if (this.isHeld('keyd') || this.isHeld('arrowright')) steerTarget += 1;
    let throttle = keyThrottle;
    let brake = keyBrake;
    let handbrake = this.isHeld('space');

    const pad = this.readGamepad();
    if (pad) {
      steerTarget = clamp(steerTarget + pad.steer, -1, 1);
      throttle = Math.max(throttle, pad.throttle);
      brake = Math.max(brake, pad.brake);
      handbrake = handbrake || pad.handbrake;
    }

    const rate = 4.5 * this.sensitivity;
    this.steerSmooth += clamp(steerTarget - this.steerSmooth, -rate * dt, rate * dt);
    if (Math.abs(steerTarget) < 0.01) {
      this.steerSmooth *= Math.max(0, 1 - 7 * dt);
    }
    return { throttle, brake, steer: clamp(this.steerSmooth, -1, 1), handbrake };
  }

  private readGamepad(): AxisState | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const pad = this.gamepadIndex !== null ? pads[this.gamepadIndex] : pads.find((p) => p && p.connected);
    if (!pad) return null;
    const deadzone = (v: number): number => (Math.abs(v) < 0.08 ? 0 : v);
    return {
      steer: deadzone(pad.axes[0] ?? 0),
      throttle: Math.max(pad.buttons[7]?.value ?? 0, deadzone(-(pad.axes[3] ?? 0))),
      brake: pad.buttons[6]?.value ?? 0,
      handbrake: pad.buttons[1]?.pressed ?? false,
    };
  }
}

const DRIVING_KEYS = new Set([
  'keyw',
  'keys',
  'keya',
  'keyd',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'space',
]);
