import { BufferAttribute, BufferGeometry } from 'three';
import type { Vec2 } from '../core/math';
import { norm, rightNormal, sub } from '../core/math';

/** Collects triangles for flat ribbons and simple boxes into one geometry. */
export class MeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    return this.positions.length / 3 - 1;
  }

  /** Flat quad strip along a polyline, from `left` to `right` lateral offsets. */
  ribbon(points: readonly Vec2[], left: number, right: number, y: number, uvScale = 0.12): void {
    if (points.length < 2) return;
    let distance = 0;
    const indices: number[][] = [];
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      const dir = norm(sub(next, prev));
      const normal = rightNormal(dir);
      if (i > 0) distance += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      const v = distance * uvScale;
      const a = this.vertex(
        points[i].x + normal.x * left,
        y,
        points[i].z + normal.z * left,
        0,
        1,
        0,
        0,
        v,
      );
      const b = this.vertex(
        points[i].x + normal.x * right,
        y,
        points[i].z + normal.z * right,
        0,
        1,
        0,
        1,
        v,
      );
      indices.push([a, b]);
    }
    for (let i = 1; i < indices.length; i++) {
      const [a0, b0] = indices[i - 1];
      const [a1, b1] = indices[i];
      this.indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  /** Dashes along a polyline, used for lane markings. */
  dashes(points: readonly Vec2[], offset: number, width: number, y: number, dash = 3, gap = 6): void {
    let position = 0;
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    }
    while (position < total) {
      const from = position;
      const to = Math.min(total, position + dash);
      const slice = sampleRange(points, from, to);
      if (slice.length >= 2) this.ribbon(slice, offset - width / 2, offset + width / 2, y, 1);
      position += dash + gap;
    }
  }

  /** Axis-aligned-ish box, rotated around the Y axis. */
  box(
    centre: Vec2,
    y: number,
    size: { x: number; y: number; z: number },
    heading = 0,
    uvScale = 0.25,
    includeTop = true,
  ): void {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const hx = size.x / 2;
    const hz = size.z / 2;
    const corners: Vec2[] = [
      { x: -hx, z: -hz },
      { x: hx, z: -hz },
      { x: hx, z: hz },
      { x: -hx, z: hz },
    ].map((c) => ({ x: centre.x + c.x * cos - c.z * sin, z: centre.z + c.x * sin + c.z * cos }));
    const top = y + size.y;
    if (includeTop) {
      const t: number[] = corners.map((c) => this.vertex(c.x, top, c.z, 0, 1, 0, 0, 0));
      this.indices.push(t[0], t[2], t[1], t[0], t[3], t[2]);
    }
    // Sides
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      const dir = norm(sub(b, a));
      const n = rightNormal(dir);
      const width = Math.hypot(b.x - a.x, b.z - a.z);
      const v0 = this.vertex(a.x, y, a.z, -n.x, 0, -n.z, 0, 0);
      const v1 = this.vertex(b.x, y, b.z, -n.x, 0, -n.z, width * uvScale, 0);
      const v2 = this.vertex(b.x, top, b.z, -n.x, 0, -n.z, width * uvScale, size.y * uvScale);
      const v3 = this.vertex(a.x, top, a.z, -n.x, 0, -n.z, 0, size.y * uvScale);
      this.indices.push(v0, v1, v2, v0, v2, v3);
    }
  }

  /** Vertical strip along a polyline, used for kerbs and walls. */
  wall(points: readonly Vec2[], offset: number, y0: number, y1: number, uvScale = 0.3): void {
    if (points.length < 2) return;
    let distance = 0;
    const columns: number[][] = [];
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      const dir = norm(sub(next, prev));
      const normal = rightNormal(dir);
      if (i > 0) distance += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      const x = points[i].x + normal.x * offset;
      const z = points[i].z + normal.z * offset;
      const u = distance * uvScale;
      columns.push([
        this.vertex(x, y0, z, normal.x, 0, normal.z, u, 0),
        this.vertex(x, y1, z, normal.x, 0, normal.z, u, (y1 - y0) * uvScale),
      ]);
    }
    for (let i = 1; i < columns.length; i++) {
      const [a0, a1] = columns[i - 1];
      const [b0, b1] = columns[i];
      this.indices.push(a0, b0, b1, a0, b1, a1);
    }
  }

  /** Corners of a rotated rectangle, handy for roofs. */
  static rectCorners(centre: Vec2, size: { x: number; z: number }, heading: number): Vec2[] {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const hx = size.x / 2;
    const hz = size.z / 2;
    return [
      { x: -hx, z: -hz },
      { x: hx, z: -hz },
      { x: hx, z: hz },
      { x: -hx, z: hz },
    ].map((c) => ({ x: centre.x + c.x * cos - c.z * sin, z: centre.z + c.x * sin + c.z * cos }));
  }

  /** Flat convex polygon, used for road markings such as turn arrows. */
  polygonFlat(points: readonly Vec2[], y: number): void {
    if (points.length < 3) return;
    // Wind the fan so it faces up (+y) whatever order the points come in, else it is culled from above.
    let twiceArea = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      twiceArea += a.z * b.x - a.x * b.z;
    }
    const ordered = twiceArea < 0 ? [...points].reverse() : points;
    const base: number[] = ordered.map((p) => this.vertex(p.x, y, p.z, 0, 1, 0, 0, 0));
    for (let i = 2; i < base.length; i++) this.indices.push(base[0], base[i - 1], base[i]);
  }

  /** Horizontal disc, used for junction surfaces. */
  disc(centre: Vec2, radius: number, y: number, segments = 18): void {
    const centreIndex = this.vertex(centre.x, y, centre.z, 0, 1, 0, 0.5, 0.5);
    const ring: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const x = centre.x + Math.cos(a) * radius;
      const z = centre.z + Math.sin(a) * radius;
      ring.push(this.vertex(x, y, z, 0, 1, 0, x * 0.08, z * 0.08));
    }
    for (let i = 1; i < ring.length; i++) this.indices.push(centreIndex, ring[i], ring[i - 1]);
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Points of a polyline between two arc lengths. */
export function sampleRange(points: readonly Vec2[], from: number, to: number): Vec2[] {
  const out: Vec2[] = [];
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const segEnd = s + length;
    if (segEnd >= from && s <= to && length > 1e-6) {
      const t0 = Math.max(0, (from - s) / length);
      const t1 = Math.min(1, (to - s) / length);
      if (out.length === 0) out.push({ x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 });
      out.push({ x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 });
    }
    s = segEnd;
  }
  return out;
}
