// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Mesh, MeshBasicMaterial } from 'three';
import { createBerlinWorld } from '../src/world/berlin';
import { createCockpit } from '../src/render/cockpit';
import { signTexture } from '../src/render/sign-textures';
import { asphaltTexture, facadeTexture, grassTexture, pavementTexture, cobbleTexture } from '../src/render/textures';
import { WorldProps } from '../src/render/props';
import { buildWorldMeshes, buildingPlots } from '../src/render/world-mesh';
import { MeshBuilder } from '../src/render/mesh-builder';
import { createVehicle, updateVehicleLights } from '../src/render/vehicles';
import type { RoadUserKind } from '../src/rules/types';
import type { SignKind } from '../src/world/types';

const world = createBerlinWorld(20260101);

describe('procedural textures and signs', () => {
  it('draws every sign kind the world uses', () => {
    const kinds = new Set<SignKind>(world.graph.signs.map((s) => s.kind));
    expect(kinds.size).toBeGreaterThan(8);
    for (const kind of kinds) {
      const texture = signTexture(kind, 30, 'Berlin-Neukölln');
      expect(texture.image.width, kind).toBe(256);
    }
  });

  it('draws the road and building textures', () => {
    expect(asphaltTexture().image.width).toBe(256);
    expect(pavementTexture().image.width).toBe(256);
    expect(grassTexture().image.width).toBe(128);
    expect(cobbleTexture().image.width).toBe(256);
    expect(facadeTexture('#d8cfc0', 5).image.width).toBe(512);
  });
});

describe('world meshes', () => {
  it('builds road, marking and kerb geometry with real vertices', () => {
    const meshes = buildWorldMeshes(world.graph);
    const geometries = [...meshes.group.children].filter((child): child is Mesh => child instanceof Mesh);
    expect(geometries.length).toBeGreaterThan(4);
    let vertices = 0;
    for (const mesh of geometries) {
      const position = mesh.geometry.getAttribute('position');
      if (position) vertices += position.count;
      if (position) {
        for (let i = 0; i < position.count; i += 97) {
          expect(Number.isFinite(position.getX(i))).toBe(true);
          expect(Number.isFinite(position.getY(i))).toBe(true);
        }
      }
    }
    expect(vertices).toBeGreaterThan(5000);
    meshes.dispose();
  });

  it('places buildings along the streets deterministically', () => {
    const a = buildingPlots(world.graph, 7);
    const b = buildingPlots(world.graph, 7);
    expect(a.length).toBeGreaterThan(40);
    expect(a[10].pos.x).toBeCloseTo(b[10].pos.x, 6);
    for (const plot of a.slice(0, 50)) {
      expect(plot.height).toBeGreaterThan(10);
      expect(Number.isFinite(plot.pos.z)).toBe(true);
    }
  });

  it('builds signs, traffic lights, trees, parked cars and the level crossing', () => {
    const props = new WorldProps(world.graph, world.parkedCars, 42, 'HIGH');
    expect(props.group.children.length).toBeGreaterThan(50);
    expect(props.signCount()).toBe(world.graph.signs.length);
    expect(props.lightJunctions().length).toBeGreaterThanOrEqual(2);
  });
});

describe('vehicles and cockpit', () => {
  const kinds: RoadUserKind[] = ['CAR', 'TRUCK', 'BUS', 'TRAM', 'BIKE', 'PEDESTRIAN', 'EMERGENCY'];

  it('creates a visual for every road user kind', () => {
    for (const kind of kinds) {
      const visual = createVehicle(kind, 0x334455);
      expect(visual.group.children.length, kind).toBeGreaterThan(0);
      updateVehicleLights(visual, 'LEFT', true, 1.2, kind === 'EMERGENCY');
    }
  });

  it('switches indicator and brake lamps', () => {
    const visual = createVehicle('CAR', 0x223344);
    updateVehicleLights(visual, 'RIGHT', true, 0);
    const lamp = visual.indicatorRight[0].material as MeshBasicMaterial;
    expect(lamp.color.getHex()).toBe(0xffa000);
    updateVehicleLights(visual, 'OFF', false, 0);
    expect((visual.brakeLights[0].material as MeshBasicMaterial).color.getHex()).not.toBe(0xff2d2d);
  });

  it('builds a cockpit with a steering wheel', () => {
    const cockpit = createCockpit();
    expect(cockpit.group.children.length).toBeGreaterThan(5);
    cockpit.wheel.rotation.x = -0.4;
    expect(cockpit.wheel.rotation.x).toBeCloseTo(-0.4);
  });
});

describe('flat polygons', () => {
  it('face up whichever way the points are ordered (roofs, arrow heads)', () => {
    const square = [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 1, z: 1 },
      { x: 0, z: 1 },
    ];
    for (const points of [square, [...square].reverse()]) {
      const builder = new MeshBuilder();
      builder.polygonFlat(points, 0);
      const geometry = builder.geometry();
      const p = geometry.getAttribute('position');
      const index = geometry.getIndex();
      expect(index).not.toBeNull();
      for (let t = 0; t < (index?.count ?? 0); t += 3) {
        const [a, b, c] = [index!.getX(t), index!.getX(t + 1), index!.getX(t + 2)];
        const ux = p.getX(b) - p.getX(a);
        const uz = p.getZ(b) - p.getZ(a);
        const vx = p.getX(c) - p.getX(a);
        const vz = p.getZ(c) - p.getZ(a);
        expect(uz * vx - ux * vz).toBeGreaterThan(0);
      }
    }
  });
});
