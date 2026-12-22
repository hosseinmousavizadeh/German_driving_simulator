import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type Material,
} from 'three';
import { InstrumentCluster } from './cockpit-gauges';

export interface Cockpit {
  group: Group;
  /** Spins around the steering column: set `wheel.rotation.x` to turn it. */
  wheel: Group;
  cluster: InstrumentCluster;
}

/*
 * Local frame: x forward, y up, z to the driver's right. The group sits at eye
 * height above the car's centre; the driver's eyes are at (0.25, 0, -0.38).
 */
const DRIVER_Z = -0.38;
const BODY_COLOUR = 0xdfe3e8;

const materials = {
  dash: new MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.9 }),
  dashTop: new MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.97 }),
  trim: new MeshStandardMaterial({ color: 0x4a5059, roughness: 0.7 }),
  piano: new MeshStandardMaterial({ color: 0x101215, roughness: 0.15, metalness: 0.3 }),
  chrome: new MeshStandardMaterial({ color: 0xb4bac2, roughness: 0.2, metalness: 0.9 }),
  leather: new MeshStandardMaterial({ color: 0x26292e, roughness: 0.6 }),
  headliner: new MeshStandardMaterial({ color: 0xc9c4ba, roughness: 1 }),
  fabric: new MeshStandardMaterial({ color: 0x555a62, roughness: 1 }),
  body: new MeshStandardMaterial({ color: BODY_COLOUR, roughness: 0.35, metalness: 0.4 }),
};

function box(w: number, h: number, d: number, material: Material, x: number, y: number, z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

/** Turns a plane (which faces +z) towards the driver and tilts its top away by `tilt` rad. */
function facingDriver(mesh: Mesh, tilt: number): Group {
  const holder = new Group();
  holder.rotation.y = -Math.PI / 2;
  mesh.rotation.x = -tilt;
  holder.add(mesh);
  return holder;
}

/*
 * Distances from the eye (x = 0.25): steering wheel ~0.45 m, instruments ~0.7 m,
 * top of the dash ~10 degrees below the horizon, windscreen header ~15 degrees above.
 */
function dashboard(group: Group): InstrumentCluster {
  // Dash body and a top that slopes down towards the windscreen.
  group.add(box(0.6, 0.34, 1.6, materials.dash, 1.2, -0.43, 0));
  const top = box(0.6, 0.04, 1.6, materials.dashTop, 1.2, -0.27, 0);
  top.rotation.z = -0.1;
  group.add(top);
  // Soft rounded front edge facing the driver.
  const edge = new Mesh(new CylinderGeometry(0.05, 0.05, 1.6, 12), materials.dash);
  edge.rotation.x = Math.PI / 2;
  edge.position.set(0.9, -0.28, 0);
  group.add(edge);

  // Instrument cluster in a binnacle on top of the dash, seen through the upper half of the wheel.
  const cluster = new InstrumentCluster();
  const screen = new Mesh(
    new PlaneGeometry(0.3, 0.117),
    new MeshBasicMaterial({ map: cluster.texture, toneMapped: false }),
  );
  const clusterHolder = facingDriver(screen, 0.2);
  clusterHolder.position.set(0.96, -0.2, DRIVER_Z);
  group.add(clusterHolder);
  group.add(box(0.1, 0.14, 0.38, materials.dashTop, 1.02, -0.2, DRIVER_Z));
  const hood = box(0.16, 0.02, 0.4, materials.dashTop, 0.95, -0.13, DRIVER_Z);
  hood.rotation.z = 0.1;
  group.add(hood);

  // Centre stack: radio screen, vents and the console between the seats.
  const radio = new Mesh(new PlaneGeometry(0.22, 0.13), new MeshBasicMaterial({ map: radioTexture(), toneMapped: false }));
  const radioHolder = facingDriver(radio, 0.25);
  radioHolder.position.set(0.88, -0.36, 0.02);
  group.add(radioHolder);
  group.add(box(0.06, 0.32, 0.28, materials.piano, 0.9, -0.6, 0.02));
  for (const z of [-0.08, 0.12, -0.68, 0.68]) vent(group, 0.87, -0.3, z);
  group.add(box(0.8, 0.18, 0.24, materials.trim, 0.45, -0.78, 0.02));
  group.add(box(0.3, 0.02, 0.18, materials.piano, 0.55, -0.685, 0.02));
  const stick = new Mesh(new CylinderGeometry(0.012, 0.016, 0.12, 8), materials.chrome);
  stick.position.set(0.55, -0.62, 0.02);
  const knob = new Mesh(new SphereGeometry(0.035, 12, 10), materials.leather);
  knob.scale.set(1, 1.3, 1);
  knob.position.set(0.55, -0.55, 0.02);
  group.add(stick, knob);
  return cluster;
}

function vent(group: Group, x: number, y: number, z: number): void {
  group.add(box(0.03, 0.06, 0.13, materials.piano, x, y, z));
  for (const dy of [-0.016, 0, 0.016]) group.add(box(0.035, 0.005, 0.12, materials.chrome, x - 0.004, y + dy, z));
}

function radioTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 150;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 150);
    gradient.addColorStop(0, '#132231');
    gradient.addColorStop(1, '#070b10');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 150);
    ctx.fillStyle = '#9fd3ff';
    ctx.font = '700 26px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('88,8 MHz', 128, 70);
    ctx.fillStyle = '#5d7a92';
    ctx.font = '500 15px Arial, sans-serif';
    ctx.fillText('Radio Berlin', 128, 98);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Steering column tilted towards the driver; the returned group spins with the steering. */
function steeringWheel(group: Group): Group {
  const column = new Group();
  column.position.set(0.68, -0.36, DRIVER_Z);
  column.rotation.z = 0.4;
  group.add(column);
  const shaft = new Mesh(new CylinderGeometry(0.035, 0.045, 0.24, 10), materials.trim);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.x = 0.13;
  column.add(shaft);
  // Indicator stalk on the left, wiper stalk on the right.
  for (const side of [-1, 1]) {
    const stalk = box(0.02, 0.018, 0.13, materials.trim, 0.06, 0.02, side * 0.1);
    column.add(stalk);
  }

  const wheel = new Group();
  column.add(wheel);
  const rim = new Mesh(new TorusGeometry(0.185, 0.03, 12, 36), materials.leather);
  rim.rotation.y = Math.PI / 2;
  const hub = new Mesh(new CylinderGeometry(0.075, 0.08, 0.06, 20), materials.leather);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = 0.02;
  const badge = new Mesh(new CylinderGeometry(0.018, 0.018, 0.01, 16), materials.chrome);
  badge.rotation.z = Math.PI / 2;
  badge.position.x = -0.012;
  wheel.add(rim, hub, badge);
  // Spokes at 3, 9 and 6 o'clock.
  for (const angle of [Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const spoke = box(0.025, 0.12, 0.045, materials.leather, 0.015, Math.cos(angle) * 0.125, Math.sin(angle) * 0.125);
    spoke.rotation.x = -angle;
    wheel.add(spoke);
  }
  return wheel;
}

function cabin(group: Group): void {
  // A-pillars run from the windscreen base back up to the roof.
  for (const side of [-1, 1]) {
    const pillar = box(0.08, 0.8, 0.08, materials.trim, 1.06, 0.04, side * 0.72);
    pillar.rotation.z = 0.77;
    group.add(pillar);
  }
  // Headliner (roof about 30 cm above the eyes), windscreen header, sun visors.
  // The rear-view mirror itself is the screen overlay drawn by the scene.
  group.add(box(1.5, 0.04, 1.6, materials.headliner, -0.02, 0.34, 0));
  group.add(box(0.08, 0.06, 1.6, materials.headliner, 0.76, 0.3, 0));
  for (const z of [DRIVER_Z, 0.4]) {
    const visor = box(0.16, 0.025, 0.42, materials.headliner, 0.64, 0.29, z);
    visor.rotation.z = 0.12;
    group.add(visor);
  }

  // Doors: panel, window sill, armrest, handle; mirror housings outside.
  for (const side of [-1, 1]) {
    const z = side * 0.8;
    group.add(box(1.7, 0.5, 0.05, materials.fabric, 0.0, -0.5, z));
    group.add(box(1.9, 0.07, 0.1, materials.trim, 0.0, -0.24, z));
    group.add(box(0.45, 0.05, 0.1, materials.leather, -0.05, -0.5, z - side * 0.05));
    group.add(box(0.1, 0.025, 0.02, materials.chrome, 0.35, -0.38, z - side * 0.035));
    group.add(box(0.14, 0.11, 0.2, materials.body, 0.95, -0.18, side * 0.98));
  }

  // Bonnet in body colour, visible beyond the dash.
  const bonnet = box(1.0, 0.05, 1.7, materials.body, 1.8, -0.4, 0);
  bonnet.rotation.z = -0.08;
  group.add(bonnet);
}

/** Interior: dashboard with live instruments, steering wheel, centre console, doors and roof. */
export function createCockpit(): Cockpit {
  const group = new Group();
  const cluster = dashboard(group);
  const wheel = steeringWheel(group);
  cabin(group);
  group.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = false;
      child.receiveShadow = false;
    }
  });
  return { group, wheel, cluster };
}
