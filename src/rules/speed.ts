import type { SpeedZone } from '../world/types';
import { ZONE_DEFAULT_LIMIT } from '../world/types';
import type { Severity } from './types';

export interface SpeedContext {
  zone: SpeedZone;
  /** Posted limit from Zeichen 274, if any. */
  posted?: number | null;
  /** Rain halves the sensible speed; not a legal limit but graded as driving style. */
  wet?: boolean;
}

export function resolveSpeedLimit(ctx: SpeedContext): number {
  const base = ctx.posted ?? ZONE_DEFAULT_LIMIT[ctx.zone];
  return base;
}

/** Schrittgeschwindigkeit, implemented as 7 km/h (RULES.md §1). */
export const WALKING_PACE_KMH = 7;

/**
 * Grading thresholds from RULES.md §1 (game design, not law):
 * +5 minor, +6..+15 error, more than +15 innerorts or in a 30-zone is a serious error.
 */
export function gradeSpeeding(speedKmh: number, limit: number, zone: SpeedZone): Severity | null {
  const over = speedKmh - limit;
  if (over <= 1) return null;
  if (zone === 'LIVING_STREET') {
    if (speedKmh > WALKING_PACE_KMH + 8) return 'SERIOUS';
    if (speedKmh > WALKING_PACE_KMH + 3) return 'ERROR';
    return 'MINOR';
  }
  if (zone === 'AUTOBAHN') {
    // No general limit; a posted limit still applies.
    if (limit >= 130) return over > 40 ? 'MINOR' : null;
  }
  if (over <= 5) return 'MINOR';
  if (over <= 15) return 'ERROR';
  const innerorts = zone === 'INNERORTS' || zone === 'TEMPO30' || zone === 'BICYCLE_ROAD';
  return innerorts ? 'SERIOUS' : 'ERROR';
}

/** Lateral distance when passing cyclists (§5 Abs. 4). */
export function requiredCyclistGap(zone: SpeedZone): number {
  return zone === 'AUSSERORTS' || zone === 'AUTOBAHN' ? 2 : 1.5;
}

/** Stopping distance rule of thumb used for the approach-speed feedback. */
export function stoppingDistance(speedKmh: number, hazardBraking = false): number {
  const reaction = (speedKmh / 10) * 3;
  const braking = (speedKmh / 10) * (speedKmh / 10);
  return reaction + (hazardBraking ? braking / 2 : braking);
}

/** Safe following distance innerorts/außerorts: half the speedometer reading in metres. */
export function safeFollowingDistance(speedKmh: number): number {
  return Math.max(5, speedKmh / 2);
}
