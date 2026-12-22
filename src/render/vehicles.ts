import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
} from 'three';
import type { RoadUserKind } from '../rules/types';

export interface VehicleVisual {
  group: Group;
  indicatorLeft: Mesh[];
  indicatorRight: Mesh[];
  brakeLights: Mesh[];
  beacon?: Mesh;
}

const LIGHT_OFF = 0x2a2a2a;

function lamp(colour: number, size = 0.1): Mesh {
  const mesh = new Mesh(new SphereGeometry(size, 6, 5), new MeshBasicMaterial({ color: LIGHT_OFF }));
  mesh.userData.colour = colour;
  return mesh;
}

const bodyMaterials = new Map<number, MeshStandardMaterial>();
function bodyMaterial(colour: number): MeshStandardMaterial {
  let material = bodyMaterials.get(colour);
  if (!material) {
    material = new MeshStandardMaterial({ color: colour, roughness: 0.4, metalness: 0.3 });
    bodyMaterials.set(colour, material);
  }
  return material;
}

const glassMaterial = new MeshStandardMaterial({ color: 0x1b2027, roughness: 0.15, metalness: 0.2 });
const tyreMaterial = new MeshStandardMaterial({ color: 0x15171a, roughness: 0.95 });
const skinMaterial = new MeshStandardMaterial({ color: 0xcf9c73, roughness: 0.9 });

function wheels(group: Group, length: number, width: number, radius = 0.33): void {
  const geometry = new CylinderGeometry(radius, radius, 0.22, 10);
  for (const dx of [length * 0.31, -length * 0.31]) {
    for (const dz of [width / 2 - 0.08, -(width / 2 - 0.08)]) {
      const wheel = new Mesh(geometry, tyreMaterial);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(dx, radius, dz);
      group.add(wheel);
    }
  }
}

/** Builds a simple but recognisable vehicle: body, cabin, lights, wheels. */
export function createVehicle(kind: RoadUserKind, colour: number): VehicleVisual {
  const group = new Group();
  const visual: VehicleVisual = { group, indicatorLeft: [], indicatorRight: [], brakeLights: [] };

  if (kind === 'PEDESTRIAN') {
    const body = new Mesh(new CylinderGeometry(0.21, 0.24, 1.1, 8), bodyMaterial(colour));
    body.position.y = 0.85;
    const head = new Mesh(new SphereGeometry(0.17, 8, 6), skinMaterial);
    head.position.y = 1.55;
    const legs = new Mesh(new CylinderGeometry(0.16, 0.15, 0.8, 6), new MeshStandardMaterial({ color: 0x2b3240 }));
    legs.position.y = 0.4;
    group.add(body, head, legs);
    return visual;
  }

  if (kind === 'BIKE') {
    const frame = new Mesh(new BoxGeometry(1.5, 0.12, 0.1), bodyMaterial(0x2b2f36));
    frame.position.y = 0.7;
    const rider = new Mesh(new CylinderGeometry(0.19, 0.22, 0.75, 8), bodyMaterial(colour));
    rider.position.set(-0.05, 1.22, 0);
    const head = new Mesh(new SphereGeometry(0.15, 8, 6), skinMaterial);
    head.position.set(-0.05, 1.72, 0);
    const wheelGeometry = new CylinderGeometry(0.34, 0.34, 0.06, 12);
    for (const dx of [0.58, -0.58]) {
      const wheel = new Mesh(wheelGeometry, tyreMaterial);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(dx, 0.34, 0);
      group.add(wheel);
    }
    const rear = lamp(0xff3b30, 0.05);
    rear.position.set(-0.75, 0.75, 0);
    group.add(frame, rider, head, rear);
    visual.brakeLights.push(rear);
    return visual;
  }

  const sizes: Record<string, { length: number; width: number; height: number; cabin: number }> = {
    CAR: { length: 4.4, width: 1.82, height: 0.76, cabin: 0.62 },
    TRUCK: { length: 9.5, width: 2.5, height: 1.5, cabin: 1.4 },
    BUS: { length: 11.8, width: 2.55, height: 2.1, cabin: 0.6 },
    TRAM: { length: 26, width: 2.4, height: 2.6, cabin: 0.5 },
    EMERGENCY: { length: 5.6, width: 2.1, height: 1.5, cabin: 1.0 },
  };
  const size = sizes[kind] ?? sizes.CAR;
  const body = new Mesh(new BoxGeometry(size.length, size.height, size.width), bodyMaterial(colour));
  body.position.y = size.height / 2 + 0.28;
  body.castShadow = true;
  group.add(body);

  if (kind === 'CAR' || kind === 'EMERGENCY' || kind === 'TRUCK') {
    const cabin = new Mesh(
      new BoxGeometry(size.length * (kind === 'TRUCK' ? 0.26 : 0.52), size.cabin, size.width * 0.92),
      kind === 'TRUCK' ? bodyMaterial(colour) : glassMaterial,
    );
    cabin.position.set(kind === 'TRUCK' ? size.length * 0.33 : -size.length * 0.03, size.height + size.cabin / 2 + 0.28, 0);
    group.add(cabin);
  } else {
    const windows = new Mesh(new BoxGeometry(size.length * 0.94, 0.9, size.width * 0.97), glassMaterial);
    windows.position.y = size.height + 0.28 - 0.3;
    group.add(windows);
  }

  wheels(group, size.length, size.width, kind === 'CAR' ? 0.33 : 0.46);

  const front = size.length / 2 - 0.08;
  const rear = -size.length / 2 + 0.08;
  const side = size.width / 2 - 0.16;
  for (const dz of [side, -side]) {
    const headlight = new Mesh(new SphereGeometry(0.1, 6, 5), new MeshBasicMaterial({ color: 0xfff3d0 }));
    headlight.position.set(front, 0.72, dz);
    group.add(headlight);
    const tail = lamp(0xff2d2d, 0.09);
    tail.position.set(rear, 0.75, dz);
    group.add(tail);
    visual.brakeLights.push(tail);
  }
  for (const [dz, list] of [
    [side, visual.indicatorRight],
    [-side, visual.indicatorLeft],
  ] as const) {
    for (const dx of [front - 0.02, rear + 0.02]) {
      const indicator = lamp(0xffa000, 0.08);
      indicator.position.set(dx, 0.78, dz);
      group.add(indicator);
      list.push(indicator);
    }
  }

  if (kind === 'EMERGENCY') {
    const beacon = new Mesh(new BoxGeometry(1.1, 0.16, 0.3), new MeshBasicMaterial({ color: 0x2f6fff }));
    beacon.position.set(0, size.height + size.cabin + 0.35, 0);
    group.add(beacon);
    visual.beacon = beacon;
    const stripe = new Mesh(new BoxGeometry(size.length * 0.96, 0.3, size.width * 1.01), bodyMaterial(0xd93b2b));
    stripe.position.y = 0.95;
    group.add(stripe);
  }
  if (kind === 'TRAM') {
    const stripe = new Mesh(new BoxGeometry(size.length * 0.98, 0.35, size.width * 1.01), bodyMaterial(0xf5c518));
    stripe.position.y = 1.0;
    group.add(stripe);
  }
  return visual;
}

export function setLamp(mesh: Mesh, on: boolean): void {
  const material = mesh.material as MeshBasicMaterial;
  material.color.setHex(on ? (mesh.userData.colour as number) : LIGHT_OFF);
}

export function updateVehicleLights(
  visual: VehicleVisual,
  indicator: string,
  braking: boolean,
  time: number,
  siren = false,
): void {
  const blink = Math.floor(time * 1.6) % 2 === 0;
  const left = indicator === 'LEFT' || indicator === 'HAZARD';
  const right = indicator === 'RIGHT' || indicator === 'HAZARD';
  for (const mesh of visual.indicatorLeft) setLamp(mesh, left && blink);
  for (const mesh of visual.indicatorRight) setLamp(mesh, right && blink);
  for (const mesh of visual.brakeLights) setLamp(mesh, braking);
  if (visual.beacon) {
    const material = visual.beacon.material as MeshBasicMaterial;
    material.color.setHex(siren && Math.floor(time * 6) % 2 === 0 ? 0x5ea0ff : 0x12284d);
  }
}
