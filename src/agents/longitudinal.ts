import type { Agent } from './agent';
import { curveSpeedLimit, distanceToSegmentEnd } from './agent';
import { ms } from '../core/math';

export interface StopPoint {
  distance: number;
  /** Speed we may have at that point (0 = full stop). */
  speed: number;
  reason: string;
}

const MAX_ACCEL = 2.4;
const COMFORT_DECEL = 3.4;
const HARD_DECEL = 7.5;

/** Speed we may drive now so that we can still honour the stop point. */
function speedForStop(stop: StopPoint): number {
  const d = Math.max(0, stop.distance);
  const v = Math.sqrt(Math.max(0, stop.speed * stop.speed + 2 * COMFORT_DECEL * d));
  return v;
}

/**
 * Picks the most restrictive constraint and moves the speed towards it.
 * Simple, stable and good enough for city traffic at 60 Hz.
 */
export function driveLongitudinal(agent: Agent, stops: StopPoint[], dt: number): void {
  const limits = [
    agent.desiredSpeed,
    agent.segment.speedLimit !== undefined ? ms(agent.segment.speedLimit) : 99,
    curveSpeedLimit(agent.segment, agent.s),
  ];
  // Slow down before a tight turn that starts at the end of this segment.
  if (agent.next && agent.next.kind === 'LINK' && agent.next.manoeuvre !== 'STRAIGHT') {
    const d = distanceToSegmentEnd(agent);
    limits.push(speedForStop({ distance: d, speed: 6, reason: 'turn' }));
  }
  let target = Math.min(...limits);
  let emergency = false;
  for (const stop of stops) {
    const allowed = speedForStop(stop);
    if (allowed < target) {
      target = allowed;
      emergency = stop.distance < 4 && stop.speed === 0;
    }
  }
  target = Math.max(0, target);
  const delta = target - agent.speed;
  const rate = delta > 0 ? MAX_ACCEL : emergency ? HARD_DECEL : COMFORT_DECEL;
  agent.speed = Math.max(0, agent.speed + Math.max(-rate * dt, Math.min(rate * dt, delta)));
  agent.braking = delta < -0.6;
}

/** Two-second gap plus a standstill buffer (§ 4 StVO). */
export function followingStop(gap: number, leaderSpeed: number): StopPoint {
  return { distance: Math.max(0, gap - 5.5), speed: Math.max(0, leaderSpeed * 0.95), reason: 'leader' };
}
