import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry } from 'three';

export interface Cockpit {
  group: Group;
  wheel: Group;
}

/** A light interior: dashboard, A-pillars, door tops and a steering wheel that turns. */
export function createCockpit(): Cockpit {
  const group = new Group();
  const dark = new MeshStandardMaterial({ color: 0x1d2127, roughness: 0.85 });
  const trim = new MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.7 });
  const plastic = new MeshStandardMaterial({ color: 0x14171b, roughness: 0.6 });

  const dashboard = new Mesh(new BoxGeometry(0.95, 0.26, 1.78), dark);
  dashboard.position.set(0.62, -0.3, 0);
  group.add(dashboard);

  // The driver sits on the left: local +z is the driver's right-hand side.
  const binnacle = new Mesh(new BoxGeometry(0.42, 0.2, 0.52), plastic);
  binnacle.position.set(0.5, -0.19, -0.38);
  group.add(binnacle);

  const bonnet = new Mesh(new BoxGeometry(1.5, 0.08, 1.8), trim);
  bonnet.position.set(1.75, -0.45, 0);
  group.add(bonnet);

  // A-pillars left and right of the windscreen.
  for (const dz of [-0.86, 0.86]) {
    const pillar = new Mesh(new BoxGeometry(0.12, 1.25, 0.14), trim);
    pillar.position.set(0.72, 0.3, dz);
    pillar.rotation.z = dz > 0 ? -0.26 : -0.26;
    group.add(pillar);
  }
  // Roof edge and door tops frame the view like in a real car.
  const roof = new Mesh(new BoxGeometry(1.5, 0.1, 1.9), trim);
  roof.position.set(0.3, 0.86, 0);
  group.add(roof);
  for (const dz of [-0.88, 0.88]) {
    const door = new Mesh(new BoxGeometry(2.1, 0.12, 0.12), trim);
    door.position.set(-0.2, -0.36, dz);
    group.add(door);
  }

  const wheel = new Group();
  const rim = new Mesh(new TorusGeometry(0.19, 0.027, 8, 22), plastic);
  rim.rotation.y = Math.PI / 2;
  const hub = new Mesh(new CylinderGeometry(0.055, 0.055, 0.05, 10), plastic);
  hub.rotation.z = Math.PI / 2;
  wheel.add(rim, hub);
  for (const angle of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) {
    const spoke = new Mesh(new BoxGeometry(0.03, 0.17, 0.035), plastic);
    spoke.position.set(0, Math.cos(angle) * 0.09, Math.sin(angle) * 0.09);
    spoke.rotation.x = -angle;
    wheel.add(spoke);
  }
  wheel.position.set(0.42, -0.2, -0.38);
  wheel.rotation.z = 0.32;
  group.add(wheel);

  return { group, wheel };
}
