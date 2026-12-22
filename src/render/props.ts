import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Color,
  Euler,
  Quaternion,
  Vector3,
} from 'three';
import { type Vec2, add, dirOf, makeRng, rightNormal, samplePolyline, scale } from '../core/math';
import type { SignalController } from '../world/signals';
import { totalWidth } from '../world/cross-section';
import type { Junction, WorldGraph } from '../world/types';
import type { ParkedCar } from '../world/berlin';
import { MeshBuilder } from './mesh-builder';
import { facadeTexture, roofTexture } from './textures';
import { buildingPlots } from './world-mesh';
import { signLook, signTexture } from './sign-textures';

interface LightHead {
  junctionId: string;
  approachId: string;
  red: Mesh;
  amber: Mesh;
  green: Mesh;
  arrow?: Mesh;
}

const LAMP_OFF = 0x1b1f24;

export class WorldProps {
  readonly group = new Group();
  private lights: LightHead[] = [];
  private barriers: Mesh[] = [];
  private barrierLights: Mesh[] = [];

  constructor(private graph: WorldGraph, parkedCars: ParkedCar[], seed: number, quality: 'LOW' | 'MEDIUM' | 'HIGH') {
    this.buildSigns();
    this.buildTrafficLights();
    this.buildBuildings(seed);
    if (quality !== 'LOW') this.buildTrees(seed);
    this.buildParkedCars(parkedCars);
    this.buildStops();
    this.buildLevelCrossing();
  }

  // --- signs -----------------------------------------------------------------
  private buildSigns(): void {
    const postGeometry = new CylinderGeometry(0.055, 0.055, 1, 6);
    const postMaterial = new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.4 });
    for (const sign of this.graph.signs) {
      const look = signLook(sign.kind);
      const plate = new Mesh(
        new PlaneGeometry(look.width, look.height),
        new MeshStandardMaterial({
          map: signTexture(sign.kind, sign.value, sign.text),
          transparent: true,
          alphaTest: 0.35,
          side: DoubleSide,
          roughness: 0.55,
        }),
      );
      plate.position.set(sign.pos.x, look.mount, sign.pos.z);
      plate.rotation.y = -sign.heading - Math.PI / 2;
      this.group.add(plate);
      if (!sign.onPole) {
        const post = new Mesh(postGeometry, postMaterial);
        post.scale.y = look.mount - look.height / 2 + 0.05;
        post.position.set(sign.pos.x, (look.mount - look.height / 2) / 2, sign.pos.z);
        this.group.add(post);
      }
    }
  }

  // --- traffic lights --------------------------------------------------------
  private buildTrafficLights(): void {
    const poleMaterial = new MeshStandardMaterial({ color: 0x3f4247, roughness: 0.5, metalness: 0.5 });
    const housingMaterial = new MeshStandardMaterial({ color: 0x23262b, roughness: 0.7 });
    const lampGeometry = new SphereGeometry(0.11, 10, 8);
    for (const junction of this.graph.junctions.values()) {
      if (junction.control !== 'TRAFFIC_LIGHT' && junction.control !== 'TRAFFIC_LIGHT_OFF') continue;
      for (const approach of junction.approaches) {
        if (!approach.canArrive) continue;
        const road = this.graph.roads.get(approach.roadId);
        if (!road) continue;
        const dir = dirOf(approach.heading);
        const normal = rightNormal(dir);
        const base = add(add(approach.pos, scale(dir, -1.6)), scale(normal, totalWidth(road) / 2 - 0.6));
        const pole = new Mesh(new CylinderGeometry(0.07, 0.085, 3.2, 8), poleMaterial);
        pole.position.set(base.x, 1.6, base.z);
        this.group.add(pole);
        const housing = new Mesh(new BoxGeometry(0.34, 0.95, 0.3), housingMaterial);
        housing.position.set(base.x, 2.75, base.z);
        housing.rotation.y = -approach.heading - Math.PI / 2;
        this.group.add(housing);

        const lamp = (colour: number, dy: number): Mesh => {
          const m = new Mesh(lampGeometry, new MeshBasicMaterial({ color: LAMP_OFF }));
          const front = add(base, scale(dir, -0.2));
          m.position.set(front.x, 2.75 + dy, front.z);
          m.userData.colour = colour;
          this.group.add(m);
          return m;
        };
        const head: LightHead = {
          junctionId: junction.id,
          approachId: approach.id,
          red: lamp(0xff3b30, 0.3),
          amber: lamp(0xffb020, 0),
          green: lamp(0x34c759, -0.3),
        };
        this.lights.push(head);
      }
    }
  }

  // --- buildings -------------------------------------------------------------
  private buildBuildings(seed: number): void {
    const plots = buildingPlots(this.graph, seed);
    const byColour = new Map<string, { builder: MeshBuilder; floors: number }>();
    const roofs = new MeshBuilder();
    for (const plot of plots) {
      const key = `${plot.colour}|${plot.floors}`;
      let entry = byColour.get(key);
      if (!entry) {
        entry = { builder: new MeshBuilder(), floors: plot.floors };
        byColour.set(key, entry);
      }
      entry.builder.box(plot.pos, 0, { x: plot.width, y: plot.height, z: plot.depth }, plot.heading, 0.075, false);
      roofs.polygonFlat(MeshBuilder.rectCorners(plot.pos, { x: plot.width, z: plot.depth }, plot.heading), plot.height);
    }
    for (const [key, entry] of byColour) {
      const colour = key.split('|')[0];
      const texture = facadeTexture(colour, entry.floors);
      texture.repeat.set(1, 1);
      const material = new MeshStandardMaterial({ map: texture, roughness: 0.85 });
      const mesh = new Mesh(entry.builder.geometry(), material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (!roofs.isEmpty) {
      this.group.add(new Mesh(roofs.geometry(), new MeshStandardMaterial({ map: roofTexture(), roughness: 0.9 })));
    }
  }

  // --- trees -----------------------------------------------------------------
  private buildTrees(seed: number): void {
    const rng = makeRng(seed ^ 0x1d2c3b4a);
    const spots: { pos: Vec2; scale: number }[] = [];
    for (const road of this.graph.roads.values()) {
      if (!road.sidewalk || road.zone === 'AUTOBAHN') continue;
      const half = totalWidth(road) / 2;
      const length = road.points.reduce(
        (sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - road.points[i - 1].x, p.z - road.points[i - 1].z)),
        0,
      );
      for (let s = 18; s < length - 18; s += 21 + rng() * 9) {
        const sample = samplePolyline(road.points, s);
        const side = rng() < 0.5 ? -1 : 1;
        const normal = rightNormal(sample.tangent);
        spots.push({ pos: add(sample.point, scale(normal, side * (half - 1.1))), scale: 0.8 + rng() * 0.5 });
      }
    }
    if (spots.length === 0) return;
    const trunk = new InstancedMesh(
      new CylinderGeometry(0.16, 0.22, 3.4, 6),
      new MeshStandardMaterial({ color: 0x5a4632, roughness: 0.95 }),
      spots.length,
    );
    const crown = new InstancedMesh(
      new SphereGeometry(1.9, 10, 8),
      new MeshStandardMaterial({ color: 0x4e7b43, roughness: 1 }),
      spots.length,
    );
    const matrix = new Matrix4();
    spots.forEach((spot, i) => {
      matrix.compose(
        new Vector3(spot.pos.x, 1.7 * spot.scale, spot.pos.z),
        new Quaternion(),
        new Vector3(spot.scale, spot.scale, spot.scale),
      );
      trunk.setMatrixAt(i, matrix);
      matrix.compose(
        new Vector3(spot.pos.x, 4.1 * spot.scale, spot.pos.z),
        new Quaternion(),
        new Vector3(spot.scale, spot.scale * 1.15, spot.scale),
      );
      crown.setMatrixAt(i, matrix);
    });
    trunk.instanceMatrix.needsUpdate = true;
    crown.instanceMatrix.needsUpdate = true;
    this.group.add(trunk, crown);
  }

  // --- parked cars -----------------------------------------------------------
  private buildParkedCars(parked: ParkedCar[]): void {
    if (parked.length === 0) return;
    const body = new InstancedMesh(
      new BoxGeometry(4.3, 1.1, 1.78),
      new MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 }),
      parked.length,
    );
    const cabin = new InstancedMesh(
      new BoxGeometry(2.3, 0.72, 1.68),
      new MeshStandardMaterial({ color: 0x1c2026, roughness: 0.3, metalness: 0.1 }),
      parked.length,
    );
    const matrix = new Matrix4();
    const colour = new Color();
    parked.forEach((car, i) => {
      const quaternion = new Quaternion().setFromEuler(new Euler(0, -car.heading, 0));
      matrix.compose(new Vector3(car.x, 0.62, car.z), quaternion, new Vector3(1, 1, 1));
      body.setMatrixAt(i, matrix);
      body.setColorAt(i, colour.setHex(car.colour));
      matrix.compose(new Vector3(car.x, 1.42, car.z), quaternion, new Vector3(1, 1, 1));
      cabin.setMatrixAt(i, matrix);
    });
    body.instanceMatrix.needsUpdate = true;
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    cabin.instanceMatrix.needsUpdate = true;
    this.group.add(body, cabin);
  }

  // --- bus and tram stops ----------------------------------------------------
  private buildStops(): void {
    const glass = new MeshStandardMaterial({ color: 0x9fb6c4, transparent: true, opacity: 0.45, roughness: 0.2 });
    const frame = new MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6, metalness: 0.4 });
    for (const feature of this.graph.features) {
      if (feature.kind !== 'BUS_STOP' && feature.kind !== 'TRAM_STOP') continue;
      const road = this.graph.roads.get(feature.roadId);
      if (!road) continue;
      const normal = rightNormal(dirOf(feature.heading));
      const spot = add(feature.pos, scale(normal, totalWidth(road) / 2 - 1.3));
      const shelter = new Group();
      const roof = new Mesh(new BoxGeometry(4.2, 0.12, 1.5), frame);
      roof.position.y = 2.4;
      const back = new Mesh(new BoxGeometry(4.2, 2.3, 0.08), glass);
      back.position.set(0, 1.25, 0.7);
      shelter.add(roof, back);
      for (const dx of [-2, 2]) {
        const post = new Mesh(new CylinderGeometry(0.06, 0.06, 2.4, 6), frame);
        post.position.set(dx, 1.2, 0.6);
        shelter.add(post);
      }
      shelter.position.set(spot.x, 0.14, spot.z);
      shelter.rotation.y = -feature.heading;
      this.group.add(shelter);
    }
  }

  // --- level crossing --------------------------------------------------------
  private buildLevelCrossing(): void {
    const feature = this.graph.features.find((f) => f.kind === 'LEVEL_CROSSING');
    if (!feature) return;
    const road = this.graph.roads.get(feature.roadId);
    if (!road) return;
    const dir = dirOf(feature.heading);
    const normal = rightNormal(dir);
    const half = totalWidth(road) / 2;
    const barrierMaterial = new MeshStandardMaterial({ color: 0xd94f3d, roughness: 0.6 });
    const white = new MeshStandardMaterial({ color: 0xf0f0ee, roughness: 0.6 });
    for (const side of [-1, 1] as const) {
      const base = add(add(feature.pos, scale(dir, side * 6)), scale(normal, side * (half - 0.4)));
      const post = new Mesh(new CylinderGeometry(0.1, 0.12, 1.4, 8), white);
      post.position.set(base.x, 0.7, base.z);
      this.group.add(post);
      const pivot = new Group();
      pivot.position.set(base.x, 1.25, base.z);
      pivot.rotation.y = -feature.heading + (side === 1 ? Math.PI : 0);
      const arm = new Mesh(new BoxGeometry(half * 1.6, 0.14, 0.14), barrierMaterial);
      arm.position.x = (half * 1.6) / 2;
      pivot.add(arm);
      this.group.add(pivot);
      this.barriers.push(arm);
      arm.userData.pivot = pivot;
      const lamp = new Mesh(new SphereGeometry(0.12, 8, 6), new MeshBasicMaterial({ color: LAMP_OFF }));
      lamp.position.set(base.x, 1.8, base.z);
      this.group.add(lamp);
      this.barrierLights.push(lamp);
    }
    // Rails across the road.
    const rails = new MeshBuilder();
    for (const offset of [-0.75, 0.75]) {
      const a = add(add(feature.pos, scale(normal, -half - 6)), scale(dir, offset));
      const b = add(add(feature.pos, scale(normal, half + 6)), scale(dir, offset));
      rails.ribbon([a, b], -0.06, 0.06, 0.03, 1);
    }
    this.group.add(
      new Mesh(rails.geometry(), new MeshStandardMaterial({ color: 0x6b7077, metalness: 0.7, roughness: 0.3 })),
    );
  }

  /** Lamp colours and barriers follow the simulation. */
  update(signals: SignalController, time: number, crossingClosed: boolean, barrierPhase: number): void {
    for (const head of this.lights) {
      const junction = this.graph.junctions.get(head.junctionId);
      if (!junction) continue;
      const state = signals.stateFor(junction, head.approachId, time);
      const flash = Math.floor(time * 1.4) % 2 === 0;
      const set = (mesh: Mesh, on: boolean): void => {
        const material = mesh.material as MeshBasicMaterial;
        material.color.setHex(on ? (mesh.userData.colour as number) : LAMP_OFF);
      };
      set(head.red, state === 'RED' || state === 'RED_AMBER');
      set(head.amber, state === 'AMBER' || state === 'RED_AMBER' || (state === 'FLASHING_AMBER' && flash));
      set(head.green, state === 'GREEN' || state === 'GREEN_ARROW');
    }
    const down = crossingClosed ? Math.min(1, barrierPhase) : 0;
    for (const arm of this.barriers) {
      const pivot = arm.userData.pivot as Group | undefined;
      if (pivot) pivot.rotation.z = -down * (Math.PI / 2);
    }
    const flashing = crossingClosed && Math.floor(time * 2) % 2 === 0;
    this.barrierLights.forEach((lamp, i) => {
      const material = lamp.material as MeshBasicMaterial;
      const on = crossingClosed && (i === 0 ? flashing : !flashing);
      material.color.setHex(on ? 0xff2d2d : LAMP_OFF);
    });
  }

  /** Junctions that have lights, for the HUD. */
  lightJunctions(): Junction[] {
    return [...this.graph.junctions.values()].filter((j) => j.control === 'TRAFFIC_LIGHT');
  }

  signCount(): number {
    return this.graph.signs.length;
  }
}
