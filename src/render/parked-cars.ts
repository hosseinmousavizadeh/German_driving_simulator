import {
  BoxGeometry,
  Color,
  Euler,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import type { ParkedCar } from '../world/berlin';
import { type CarTemplate, isPaint, pickModel } from './models';

function carMatrix(car: ParkedCar, y = 0): Matrix4 {
  const quaternion = new Quaternion().setFromEuler(new Euler(0, -car.heading, 0));
  return new Matrix4().compose(new Vector3(car.x, y, car.z), quaternion, new Vector3(1, 1, 1));
}

/** Two instanced boxes per car: the look without external models. */
function proceduralParkedCars(parked: ParkedCar[]): Object3D[] {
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
  const colour = new Color();
  parked.forEach((car, i) => {
    body.setMatrixAt(i, carMatrix(car, 0.62));
    body.setColorAt(i, colour.setHex(car.colour));
    cabin.setMatrixAt(i, carMatrix(car, 1.42));
  });
  body.instanceMatrix.needsUpdate = true;
  if (body.instanceColor) body.instanceColor.needsUpdate = true;
  cabin.instanceMatrix.needsUpdate = true;
  return [body, cabin];
}

/** One InstancedMesh per model part, so a street full of parked cars costs a few draw calls. */
function modelParkedCars(template: CarTemplate, parked: ParkedCar[]): Object3D[] {
  const out: Object3D[] = [];
  template.root.updateMatrixWorld(true);
  const colour = new Color();
  const matrix = new Matrix4();
  template.root.traverse((child) => {
    if (!(child instanceof Mesh) || Array.isArray(child.material)) return;
    const original = child.material as Material;
    const paint = isPaint(original);
    let material = original;
    if (paint) {
      // Instance colours multiply the material colour, so the paint base is white.
      const white = (original as MeshStandardMaterial).clone();
      white.color.setHex(0xffffff);
      material = white;
    }
    const mesh = new InstancedMesh(child.geometry, material, parked.length);
    parked.forEach((car, i) => {
      mesh.setMatrixAt(i, matrix.multiplyMatrices(carMatrix(car), child.matrixWorld));
      if (paint) mesh.setColorAt(i, colour.setHex(car.colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    out.push(mesh);
  });
  return out;
}

/** Parked cars along the kerbs: Quaternius models when loaded, boxes otherwise. */
export function buildParkedCars(parked: ParkedCar[], cars: CarTemplate[]): Object3D[] {
  if (parked.length === 0) return [];
  if (cars.length === 0) return proceduralParkedCars(parked);
  const byModel = new Map<CarTemplate, ParkedCar[]>();
  for (const car of parked) {
    const template = pickModel(cars, car.colour) as CarTemplate;
    const list = byModel.get(template) ?? [];
    list.push(car);
    byModel.set(template, list);
  }
  return [...byModel].flatMap(([template, list]) => modelParkedCars(template, list));
}
