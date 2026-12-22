import {
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector2,
} from 'three';
import { type Vec2, add, dirOf, makeRng, rightNormal, samplePolyline, scale } from '../core/math';
import { crossSection, totalWidth } from '../world/cross-section';
import type { Lane, Road, WorldGraph } from '../world/types';
import type { WorldTextures } from './asset-textures';
import { MeshBuilder, sampleRange } from './mesh-builder';
import { asphaltTexture, bikeLaneTexture, grassTexture, pavementTexture } from './textures';

const MARK_Y = 0.013;
const PAVEMENT_H = 0.14;

export interface WorldMeshes {
  group: Group;
  dispose(): void;
}

function mesh(builder: MeshBuilder, material: MeshStandardMaterial, renderOrder = 0): Mesh | null {
  if (builder.isEmpty) return null;
  const m = new Mesh(builder.geometry(), material);
  m.receiveShadow = true;
  m.renderOrder = renderOrder;
  return m;
}

function carriagewayBounds(road: Road): { left: number; right: number } {
  const slots = crossSection(road).filter((s) => s.kind !== 'SIDEWALK');
  const left = Math.min(...slots.map((s) => s.offset - s.width / 2));
  const right = Math.max(...slots.map((s) => s.offset + s.width / 2));
  return { left, right };
}

/**
 * Builds all static road geometry: surfaces, kerbs, markings, rails.
 * `textures` holds optional photo textures (Poly Haven); anything missing is drawn procedurally.
 */
export function buildWorldMeshes(graph: WorldGraph, textures: WorldTextures = {}): WorldMeshes {
  const group = new Group();
  const asphalt = new MeshStandardMaterial({
    map: textures.asphalt ?? asphaltTexture(),
    normalMap: textures.asphaltNormal ?? null,
    normalScale: new Vector2(0.6, 0.6),
    // The photo is lighter than Berlin asphalt; darken it so markings keep their contrast.
    color: textures.asphalt ? 0x8c8c8c : 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
  });
  const bikeMat = new MeshStandardMaterial({ map: bikeLaneTexture(), roughness: 0.95 });
  const pavementMat = new MeshStandardMaterial({
    map: textures.pavement ?? pavementTexture(),
    normalMap: textures.pavementNormal ?? null,
    roughness: 0.9,
  });
  const kerbMat = new MeshStandardMaterial({ color: 0xb8b4ab, roughness: 0.8 });
  const whiteMat = new MeshStandardMaterial({
    color: 0xf2f2ef,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const railMat = new MeshStandardMaterial({ color: 0x5d6168, roughness: 0.35, metalness: 0.7 });
  const grassMat = new MeshStandardMaterial({ map: textures.grass ?? grassTexture(), roughness: 1 });
  const groundMat = textures.ground ? new MeshStandardMaterial({ map: textures.ground, roughness: 1 }) : grassMat;

  const road = new MeshBuilder();
  const bike = new MeshBuilder();
  const pavement = new MeshBuilder();
  const kerb = new MeshBuilder();
  const marks = new MeshBuilder();
  const rails = new MeshBuilder();
  const grass = new MeshBuilder();

  for (const r of graph.roads.values()) {
    const bounds = carriagewayBounds(r);
    road.ribbon(r.points, bounds.left, bounds.right, 0);
    for (const slot of crossSection(r)) {
      if (slot.kind === 'BIKE') {
        bike.ribbon(r.points, slot.offset - slot.width / 2, slot.offset + slot.width / 2, 0.004);
      }
      if (slot.kind === 'SIDEWALK') {
        const inner = slot.offset - Math.sign(slot.offset) * (slot.width / 2);
        const outer = slot.offset + Math.sign(slot.offset) * (slot.width / 2);
        pavement.ribbon(r.points, Math.min(inner, outer), Math.max(inner, outer), PAVEMENT_H);
        kerb.wall(r.points, inner, 0, PAVEMENT_H);
      }
      if (slot.kind === 'TRAM') {
        rails.ribbon(r.points, slot.offset - 0.78, slot.offset - 0.68, 0.015);
        rails.ribbon(r.points, slot.offset + 0.68, slot.offset + 0.78, 0.015);
      }
    }
    addRoadMarkings(marks, r, graph);
  }

  for (const junction of graph.junctions.values()) {
    if (junction.control === 'LINK') {
      road.disc(junction.pos, junction.radius + 1.5, 0.001, 12);
      continue;
    }
    road.disc(junction.pos, junction.radius + 0.6, 0.001, 24);
    if (junction.control === 'ROUNDABOUT') {
      const island = junction.islandRadius ?? junction.radius * 0.55;
      kerb.wall(circlePoints(junction.pos, island), 0, 0, 0.2);
      grass.disc(junction.pos, island, 0.2, 24);
    }
    addJunctionMarkings(marks, junction, graph);
  }

  const parts: (Mesh | null)[] = [
    mesh(road, asphalt),
    mesh(bike, bikeMat, 1),
    mesh(pavement, pavementMat),
    mesh(kerb, kerbMat),
    mesh(marks, whiteMat, 2),
    mesh(rails, railMat, 2),
    mesh(grass, grassMat),
  ];
  for (const part of parts) if (part) group.add(part);

  // Ground far beyond the city.
  const ground = new Mesh(new PlaneGeometry(9000, 9000, 90, 90), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  group.add(ground);

  return {
    group,
    dispose(): void {
      group.traverse((child) => {
        if (child instanceof Mesh) {
          child.geometry.dispose();
          const material = child.material;
          if (Array.isArray(material)) material.forEach((m) => m.dispose());
          else material.dispose();
        }
      });
    },
  };
}

function circlePoints(centre: Vec2, radius: number, segments = 28): Vec2[] {
  const points: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push({ x: centre.x + Math.cos(a) * radius, z: centre.z + Math.sin(a) * radius });
  }
  return points;
}

function addRoadMarkings(marks: MeshBuilder, road: Road, graph: WorldGraph): void {
  const slots = crossSection(road);
  const carSlots = slots.filter((s) => s.kind === 'CAR');
  const forward = carSlots.filter((s) => s.dir === 1).sort((a, b) => a.offset - b.offset);
  const backward = carSlots.filter((s) => s.dir === -1).sort((a, b) => a.offset - b.offset);

  // Centre line between the directions (dashed innerorts, solid on country roads).
  if (forward.length > 0 && backward.length > 0) {
    const centre = (backward[backward.length - 1].offset + backward[backward.length - 1].width / 2 + forward[0].offset - forward[0].width / 2) / 2;
    if (road.zone === 'AUSSERORTS' || road.tram) {
      marks.ribbon(road.points, centre - 0.06, centre + 0.06, MARK_Y, 1);
    } else {
      marks.dashes(road.points, centre, 0.12, MARK_Y, 4, 6);
    }
  }
  // Dashed dividers between lanes of the same direction.
  for (const group of [forward, backward]) {
    for (let i = 1; i < group.length; i++) {
      const offset = (group[i - 1].offset + group[i - 1].width / 2 + group[i].offset - group[i].width / 2) / 2;
      marks.dashes(road.points, offset, 0.12, MARK_Y, road.zone === 'AUTOBAHN' ? 6 : 3, road.zone === 'AUTOBAHN' ? 12 : 6);
    }
  }
  // Edge line for country roads and the Autobahn.
  if (road.zone === 'AUSSERORTS' || road.zone === 'AUTOBAHN') {
    const bounds = carriagewayBounds(road);
    marks.ribbon(road.points, bounds.right - 0.22, bounds.right - 0.1, MARK_Y, 1);
    marks.ribbon(road.points, bounds.left + 0.1, bounds.left + 0.22, MARK_Y, 1);
  }
  // Bike lane boundary.
  for (const slot of slots) {
    if (slot.kind !== 'BIKE') continue;
    const inner = slot.offset - Math.sign(slot.offset || 1) * (slot.width / 2);
    marks.dashes(road.points, inner, 0.1, MARK_Y, 1.2, 1.2);
  }
  // Zebra crossings (Zeichen 293).
  for (const feature of graph.features) {
    if (feature.kind !== 'ZEBRA' || feature.roadId !== road.id) continue;
    const bounds = carriagewayBounds(road);
    const dir = dirOf(feature.heading);
    const normal = rightNormal(dir);
    const stripes = 7;
    for (let i = 0; i < stripes; i++) {
      const offset = (i - (stripes - 1) / 2) * 0.85;
      const centre = add(feature.pos, scale(dir, offset));
      const a = add(centre, scale(normal, bounds.left + 0.3));
      const b = add(centre, scale(normal, bounds.right - 0.3));
      marks.ribbon([a, b], -0.26, 0.26, MARK_Y, 1);
    }
  }
}

/** Stop lines, waiting lines and turn arrows at a junction. */
function addJunctionMarkings(marks: MeshBuilder, junction: { id: string; radius: number; approaches: { id: string; sign: string; canArrive: boolean }[]; control: string }, graph: WorldGraph): void {
  for (const approach of junction.approaches) {
    if (!approach.canArrive) continue;
    const lanes = [...graph.lanes.values()].filter(
      (l) => l.roadId === approach.id && l.toJunction === junction.id && l.kind === 'CAR',
    );
    if (lanes.length === 0) continue;
    const solid = approach.sign === 'STOP' || junction.control === 'TRAFFIC_LIGHT';
    const dashed = approach.sign === 'GIVE_WAY' || junction.control === 'ROUNDABOUT';
    for (const lane of lanes) {
      const at = Math.max(0.6, lane.length - 1.4);
      const slice = sampleRange(lane.path, at - 0.25, at + 0.25);
      if (slice.length >= 2) {
        if (solid) marks.ribbon(slice, -lane.width / 2 + 0.1, lane.width / 2 - 0.1, MARK_Y, 1);
        else if (dashed) {
          const sample = samplePolyline(lane.path, at);
          const normal = rightNormal(sample.tangent);
          for (let i = -2; i <= 2; i++) {
            const centre = add(sample.point, scale(normal, i * 0.7));
            marks.ribbon(
              [add(centre, scale(sample.tangent, -0.22)), add(centre, scale(sample.tangent, 0.22))],
              -0.22,
              0.22,
              MARK_Y,
              1,
            );
          }
        }
      }
      // Turn arrows where a lane is reserved for one manoeuvre.
      const links = graph.outLinks.get(lane.id) ?? [];
      const manoeuvres = new Set(links.map((l) => l.manoeuvre));
      if (lane.length > 30 && manoeuvres.size === 1 && !manoeuvres.has('STRAIGHT')) {
        addArrow(marks, lane, lane.length - 9, [...manoeuvres][0] === 'LEFT' ? -1 : 1);
      }
    }
  }
}

function addArrow(marks: MeshBuilder, lane: Lane, s: number, side: -1 | 1): void {
  const sample = samplePolyline(lane.path, s);
  const dir = sample.tangent;
  const normal = rightNormal(dir);
  const base = sample.point;
  const shaftA = add(base, scale(dir, -2.2));
  const shaftB = add(base, scale(dir, 0.6));
  marks.ribbon([shaftA, shaftB], -0.16, 0.16, MARK_Y, 1);
  const tip = add(add(base, scale(dir, 1.1)), scale(normal, side * 1.5));
  const bend = add(base, scale(dir, 0.9));
  marks.ribbon([bend, add(bend, scale(normal, side * 1.1))], -0.16, 0.16, MARK_Y, 1);
  marks.polygonFlat(
    [
      add(tip, scale(normal, side * 0.7)),
      add(add(tip, scale(dir, 0.5)), scale(normal, side * -0.15)),
      add(add(tip, scale(dir, -0.5)), scale(normal, side * -0.15)),
    ],
    MARK_Y,
  );
}

/** Random but deterministic building rows along the streets. */
export function buildingPlots(graph: WorldGraph, seed: number): {
  pos: Vec2;
  heading: number;
  width: number;
  depth: number;
  height: number;
  colour: string;
  floors: number;
}[] {
  const rng = makeRng(seed ^ 0x7f4a7c15);
  const colours = ['#d8cfc0', '#cbb99f', '#b9a78e', '#e3ddd1', '#c4b7a6', '#a8927b', '#d2c3ae'];
  const plots: ReturnType<typeof buildingPlots> = [];
  for (const road of graph.roads.values()) {
    if (!road.buildings) continue;
    const half = totalWidth(road) / 2;
    const length = road.points.reduce(
      (sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - road.points[i - 1].x, p.z - road.points[i - 1].z)),
      0,
    );
    for (const side of [-1, 1] as const) {
      let s = 14 + rng() * 10;
      while (s < length - 20) {
        const width = 14 + rng() * 16;
        const depth = 13 + rng() * 9;
        const floors = road.zone === 'TEMPO30' ? 4 + Math.floor(rng() * 2) : 5 + Math.floor(rng() * 2);
        const sample = samplePolyline(road.points, s + width / 2);
        const normal = rightNormal(sample.tangent);
        const pos = add(sample.point, scale(normal, side * (half + depth / 2 + 0.6)));
        plots.push({
          pos,
          heading: Math.atan2(sample.tangent.z, sample.tangent.x),
          width,
          depth,
          height: floors * 3.3 + 1.2,
          colour: colours[Math.floor(rng() * colours.length)],
          floors,
        });
        s += width + 1 + rng() * 3;
      }
    }
  }
  return plots;
}

export const MARKING_SIDE = DoubleSide;
