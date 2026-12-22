import {
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  Box3,
  Group,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  Vector3,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ModelAsset } from './assets';

/*
 * Quaternius models are authored with the front towards +Z and the left side
 * towards +X. Vehicle visuals here use front = +X and left = -Z, so every model
 * is turned by +90 degrees around Y, scaled to the simulation's size and put
 * on the ground with its centre at the origin.
 */

/** Car materials that are not body paint (glass, tyres, trim, lamps). */
const FIXED_CAR_MATERIALS = new Set([
  'Windows',
  'Black',
  'Grey',
  'Headlights',
  'TailLights',
  'WhiteLights',
  'BlueLights',
  'Material.007',
]);

export interface CarTemplate {
  root: Group;
  length: number;
  width: number;
}

export interface PersonTemplate {
  root: Group;
  walk?: AnimationClip;
  idle?: AnimationClip;
}

export interface ModelLibrary {
  cars: CarTemplate[];
  people: PersonTemplate[];
}

export const NO_MODELS: ModelLibrary = { cars: [], people: [] };

/** Turns, scales and grounds a model so its bounding box is `size` (x = length, z = width). */
function normalise(scene: Object3D, size: { x: number; y?: number; z: number }): Group {
  const root = new Group();
  root.add(scene);
  scene.rotation.y = Math.PI / 2;
  root.updateMatrixWorld(true);
  const measured = new Box3().setFromObject(root).getSize(new Vector3());
  const sx = size.x / measured.x;
  const sz = size.z / measured.z;
  const sy = size.y !== undefined ? size.y / measured.y : (sx + sz) / 2;
  // The scale is in the model's own frame, which is turned by 90 degrees: its x is our z.
  scene.scale.set(scene.scale.x * sz, scene.scale.y * sy, scene.scale.z * sx);
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root);
  const centre = box.getCenter(new Vector3());
  scene.position.set(scene.position.x - centre.x, scene.position.y - box.min.y, scene.position.z - centre.z);
  root.updateMatrixWorld(true);
  return root;
}

export function prepareCar(asset: ModelAsset, length: number, width: number): CarTemplate {
  return { root: normalise(asset.scene.clone(true), { x: length, z: width }), length, width };
}

/** People are scaled uniformly to `height` metres. */
export function preparePerson(asset: ModelAsset, height = 1.75): PersonTemplate {
  // Skinned meshes need SkeletonUtils to copy; the shared asset stays untouched.
  const scene = cloneSkinned(asset.scene);
  scene.updateMatrixWorld(true);
  const measured = new Box3().setFromObject(scene).getSize(new Vector3());
  const scale = height / measured.y;
  // Footprint from the turned model (depth along x), keeping proportions.
  const root = normalise(scene, { x: measured.z * scale, y: height, z: measured.x * scale });
  const clip = (name: string): AnimationClip | undefined =>
    asset.animations.find((a) => a.name.toLowerCase().endsWith(name));
  return { root, walk: clip('_walk'), idle: clip('_idle') };
}

export function buildModelLibrary(
  cars: ModelAsset[],
  people: ModelAsset[],
  carSize: { length: number; width: number },
): ModelLibrary {
  return {
    cars: cars.map((asset) => prepareCar(asset, carSize.length, carSize.width)),
    people: people.map((asset) => preparePerson(asset)),
  };
}

export function isPaint(material: Material): boolean {
  return !FIXED_CAR_MATERIALS.has(material.name);
}

const paintCache = new Map<string, Material>();

/** A copy of a car template with its body painted in `colour`. Geometry is shared. */
export function carInstance(template: CarTemplate, colour: number): Group {
  const group = template.root.clone(true);
  group.traverse((child) => {
    if (!(child instanceof Mesh) || Array.isArray(child.material)) return;
    const original = child.material as MeshStandardMaterial;
    if (!isPaint(original)) return;
    const key = `${original.uuid}|${colour}`;
    let paint = paintCache.get(key);
    if (!paint) {
      const copy = original.clone();
      copy.color.setHex(colour);
      copy.roughness = 0.4;
      copy.metalness = 0.3;
      paint = copy;
      paintCache.set(key, paint);
    }
    child.material = paint;
    child.castShadow = true;
  });
  return group;
}

export interface PersonInstance {
  group: Group;
  mixer: AnimationMixer;
  walk?: AnimationAction;
  idle?: AnimationAction;
  mode: 'walk' | 'idle';
}

/** A skinned copy of a person with its own animation mixer. */
export function personInstance(template: PersonTemplate): PersonInstance {
  const group = cloneSkinned(template.root) as Group;
  const mixer = new AnimationMixer(group);
  const walk = template.walk ? mixer.clipAction(template.walk) : undefined;
  const idle = template.idle ? mixer.clipAction(template.idle) : undefined;
  (idle ?? walk)?.play();
  return { group, mixer, walk, idle, mode: 'idle' };
}

/** The Quaternius walk cycle covers about 1.4 m per second at timeScale 1. */
const WALK_CLIP_SPEED = 1.4;
const BLEND_SECONDS = 0.25;

/** Cross-fades between idle and walk and advances the animation by `dt` seconds. */
export function animatePerson(person: PersonInstance, speed: number, dt: number): void {
  const mode = speed > 0.1 && person.walk ? 'walk' : 'idle';
  if (mode !== person.mode) {
    const next = mode === 'walk' ? person.walk : person.idle;
    const previous = mode === 'walk' ? person.idle : person.walk;
    next?.reset().setEffectiveWeight(1).fadeIn(BLEND_SECONDS).play();
    previous?.fadeOut(BLEND_SECONDS);
    person.mode = mode;
  }
  if (mode === 'walk' && person.walk) person.walk.timeScale = speed / WALK_CLIP_SPEED;
  person.mixer.update(dt);
}

/** Stable number from an id string, used to vary models between pedestrians. */
export function idHash(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/** Deterministic pick so the same agent colour always gets the same model. */
export function pickModel<T>(list: readonly T[], seed: number): T | undefined {
  if (list.length === 0) return undefined;
  return list[Math.abs(Math.floor(seed)) % list.length];
}
