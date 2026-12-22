import type { ObservationTimestamps } from '../rules/types';

export type LookKind =
  | 'MIRROR_LEFT'
  | 'MIRROR_INTERIOR'
  | 'MIRROR_RIGHT'
  | 'SHOULDER_LEFT'
  | 'SHOULDER_RIGHT';

export interface LookEvent {
  kind: LookKind;
  time: number;
}

const NEVER = -1e6;

/**
 * Records what the driver has looked at and when. The exam needs this for the
 * Rückschaupflicht (RULES.md §4): mirror check first, shoulder check right before turning.
 */
export class ObservationTracker {
  private last: Record<LookKind, number> = {
    MIRROR_LEFT: NEVER,
    MIRROR_INTERIOR: NEVER,
    MIRROR_RIGHT: NEVER,
    SHOULDER_LEFT: NEVER,
    SHOULDER_RIGHT: NEVER,
  };
  private log: LookEvent[] = [];
  /** Head yaw in radians, animated towards the look target. */
  headYaw = 0;
  private targetYaw = 0;
  private holdUntil = 0;
  private activeLook: LookKind | null = null;

  /** Q / E: a 0.4 s head turn over the shoulder. */
  shoulderCheck(side: 'LEFT' | 'RIGHT', time: number): void {
    const kind: LookKind = side === 'LEFT' ? 'SHOULDER_LEFT' : 'SHOULDER_RIGHT';
    this.record(kind, time);
    this.targetYaw = side === 'LEFT' ? -2.05 : 2.05;
    this.holdUntil = time + 0.45;
    this.activeLook = kind;
  }

  /** 1 / 2 / 3: look at the left, interior or right mirror. */
  mirrorCheck(which: 'LEFT' | 'INTERIOR' | 'RIGHT', time: number): void {
    const kind: LookKind =
      which === 'LEFT' ? 'MIRROR_LEFT' : which === 'RIGHT' ? 'MIRROR_RIGHT' : 'MIRROR_INTERIOR';
    this.record(kind, time);
    this.targetYaw = which === 'LEFT' ? -0.62 : which === 'RIGHT' ? 0.62 : -0.12;
    this.holdUntil = time + 0.4;
    this.activeLook = kind;
  }

  /** Free mouse look also counts as observation when it points at a mirror. */
  freeLook(yaw: number, time: number): void {
    this.targetYaw = yaw;
    this.holdUntil = time + 0.2;
    if (yaw < -1.4) this.record('SHOULDER_LEFT', time);
    else if (yaw > 1.4) this.record('SHOULDER_RIGHT', time);
    else if (yaw < -0.45) this.record('MIRROR_LEFT', time);
    else if (yaw > 0.45) this.record('MIRROR_RIGHT', time);
  }

  private record(kind: LookKind, time: number): void {
    this.last[kind] = time;
    this.log.push({ kind, time });
    if (this.log.length > 400) this.log.splice(0, 200);
  }

  update(dt: number, time: number): void {
    if (time > this.holdUntil) {
      this.targetYaw = 0;
      this.activeLook = null;
    }
    const rate = 7.5;
    const delta = this.targetYaw - this.headYaw;
    this.headYaw += Math.max(-rate * dt, Math.min(rate * dt, delta));
  }

  /** Has the driver looked at `kind` within the last `withinSeconds`? */
  lookedAt(kind: LookKind, withinSeconds: number, now: number): boolean {
    return now - this.last[kind] <= withinSeconds;
  }

  /** Any mirror, for "did they check their mirrors at all" questions. */
  lookedAtAnyMirror(withinSeconds: number, now: number): boolean {
    return (
      this.lookedAt('MIRROR_LEFT', withinSeconds, now) ||
      this.lookedAt('MIRROR_INTERIOR', withinSeconds, now) ||
      this.lookedAt('MIRROR_RIGHT', withinSeconds, now)
    );
  }

  timestamps(): ObservationTimestamps {
    return {
      mirrorLeft: this.last.MIRROR_LEFT,
      mirrorInterior: this.last.MIRROR_INTERIOR,
      mirrorRight: this.last.MIRROR_RIGHT,
      shoulderLeft: this.last.SHOULDER_LEFT,
      shoulderRight: this.last.SHOULDER_RIGHT,
    };
  }

  recent(count = 6): LookEvent[] {
    return this.log.slice(-count).reverse();
  }

  get currentLook(): LookKind | null {
    return this.activeLook;
  }

  reset(): void {
    for (const key of Object.keys(this.last) as LookKind[]) this.last[key] = NEVER;
    this.log = [];
    this.headYaw = 0;
    this.targetYaw = 0;
    this.activeLook = null;
  }
}
