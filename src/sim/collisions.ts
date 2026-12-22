import { type Vec2, dist, dot, norm, sub } from '../core/math';
import { carCorners } from '../vehicle/car';

export interface Box {
  pos: Vec2;
  heading: number;
  length: number;
  width: number;
}

function axes(box: Box): Vec2[] {
  const cos = Math.cos(box.heading);
  const sin = Math.sin(box.heading);
  return [
    { x: cos, z: sin },
    { x: -sin, z: cos },
  ];
}

function project(corners: Vec2[], axis: Vec2): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const corner of corners) {
    const value = dot(corner, axis);
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

/** Separating-axis test between two oriented boxes. */
export function boxesOverlap(a: Box, b: Box): boolean {
  if (dist(a.pos, b.pos) > (a.length + b.length) / 2 + (a.width + b.width) / 2) return false;
  const cornersA = carCorners(a.pos, a.heading, a.length, a.width);
  const cornersB = carCorners(b.pos, b.heading, b.length, b.width);
  for (const axis of [...axes(a), ...axes(b)]) {
    const pa = project(cornersA, axis);
    const pb = project(cornersB, axis);
    if (pa.max < pb.min || pb.max < pa.min) return false;
  }
  return true;
}

/** Time to collision along the ego heading, assuming both keep their speed. */
export function timeToCollision(
  egoPos: Vec2,
  egoHeading: number,
  egoSpeed: number,
  other: { pos: Vec2; heading: number; speed: number; length: number },
  egoLength: number,
): number {
  const dir = { x: Math.cos(egoHeading), z: Math.sin(egoHeading) };
  const delta = sub(other.pos, egoPos);
  const forward = dot(delta, dir);
  const lateral = Math.abs(dot(delta, { x: -dir.z, z: dir.x }));
  if (forward <= 0 || lateral > 2.1) return Infinity;
  const gap = forward - (egoLength + other.length) / 2;
  const otherForward = other.speed * dot(norm({ x: Math.cos(other.heading), z: Math.sin(other.heading) }), dir);
  const closing = egoSpeed - otherForward;
  if (closing <= 0.3) return Infinity;
  return Math.max(0, gap / closing);
}
