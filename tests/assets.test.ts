// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, InstancedMesh, Mesh, type MeshStandardMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AGENT_SIZES } from '../src/agents/agent';
import {
  CAR_MODEL_FILES,
  ENGINE_WORKLET_FILE,
  type AssetFetcher,
  type ModelAsset,
  PERSON_MODEL_FILES,
  SIGN_FILES,
  TEXTURE_FILES,
  loadRenderAssets,
} from '../src/render/assets';
import { worldTextures } from '../src/render/asset-textures';
import { animatePerson, carInstance, personInstance, prepareCar, preparePerson } from '../src/render/models';
import { buildParkedCars } from '../src/render/parked-cars';
import { rasteriseSign } from '../src/render/sign-image';
import { createVehicle } from '../src/render/vehicles';
import { buildWorldMeshes } from '../src/render/world-mesh';
import { createBerlinWorld } from '../src/world/berlin';
import { IDLE_RPM, MAX_RPM, engineRpm } from '../src/vehicle/engine-rpm';

/** Vitest runs from the project root. */
const assetPath = (file: string): string => `public/media/${file}`;
const kmh = (v: number): number => v / 3.6;

function loadGlb(file: string): Promise<ModelAsset> {
  const bytes = readFileSync(assetPath(file));
  // A plain ArrayBuffer (not a Node Buffer slice) so GLTFLoader detects binary glTF.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Promise((resolve, reject) =>
    new GLTFLoader().parse(buffer, '', (g) => resolve({ scene: g.scene, animations: g.animations }), reject),
  );
}

describe('engine rpm for the sound', () => {
  it('idles at standstill and revs freely in P and N', () => {
    expect(engineRpm(0, 0, 'D')).toBe(IDLE_RPM);
    expect(engineRpm(0, 0, 'P')).toBe(IDLE_RPM);
    expect(engineRpm(0, 1, 'N')).toBeGreaterThan(3000);
  });

  it('cruises at a plausible rpm and holds the gear longer under full throttle', () => {
    const cruise = engineRpm(kmh(50), 0.2, 'D');
    expect(cruise).toBeGreaterThan(1400);
    expect(cruise).toBeLessThan(2400);
    expect(engineRpm(kmh(50), 1, 'D')).toBeGreaterThan(cruise);
  });

  it('never exceeds the limit and never drops below idle', () => {
    for (let v = 0; v <= 200; v += 5) {
      for (const throttle of [0, 0.5, 1]) {
        const rpm = engineRpm(kmh(v), throttle, 'D');
        expect(rpm).toBeGreaterThanOrEqual(IDLE_RPM);
        expect(rpm).toBeLessThanOrEqual(MAX_RPM);
      }
    }
  });

  it('uses first gear in reverse', () => {
    // 18 km/h at 8 km/h per 1000 rpm; there is no higher gear to shift into.
    expect(engineRpm(kmh(-18), 0, 'R')).toBeCloseTo(2250, 0);
  });
});

describe('asset manifest', () => {
  it('points at files that exist in public/media', () => {
    const files = [
      ...Object.values(TEXTURE_FILES),
      ...CAR_MODEL_FILES,
      ...PERSON_MODEL_FILES,
      ...Object.values(SIGN_FILES),
      ENGINE_WORKLET_FILE,
    ];
    for (const file of files) expect(existsSync(assetPath(file as string)), file).toBe(true);
  });

  it('keeps signs with a number or place name procedural', () => {
    for (const kind of ['Z274_SPEED_LIMIT', 'Z278_SPEED_LIMIT_END', 'Z310_TOWN_START', 'Z311_TOWN_END', 'Z1002_BENT_PRIORITY']) {
      expect(SIGN_FILES[kind as keyof typeof SIGN_FILES], kind).toBeUndefined();
    }
  });
});

describe('asset loading falls back instead of failing', () => {
  it('returns empty assets and lists every file when nothing loads', async () => {
    const failing: AssetFetcher = {
      image: () => Promise.reject(new Error('offline')),
      model: () => Promise.reject(new Error('offline')),
    };
    const { assets, report } = await loadRenderAssets('/assets', failing);
    expect(assets.cars).toHaveLength(0);
    expect(assets.people).toHaveLength(0);
    expect(Object.keys(assets.images)).toHaveLength(0);
    expect(Object.keys(assets.signs)).toHaveLength(0);
    expect(report.loaded).toBe(0);
    expect(report.failed).toContain(TEXTURE_FILES.asphalt);
    expect(report.failed).toContain(CAR_MODEL_FILES[0]);
  });

  it('keeps what loaded and fetches a shared sign drawing once', async () => {
    const requested: string[] = [];
    const imagesOnly: AssetFetcher = {
      image: (url) => {
        requested.push(url);
        return Promise.resolve(document.createElement('img'));
      },
      model: () => Promise.reject(new Error('no models')),
    };
    const { assets } = await loadRenderAssets('/assets/', imagesOnly);
    expect(assets.images.asphalt).toBeDefined();
    expect(assets.signs.Z205_GIVE_WAY).toBeDefined();
    expect(assets.signs.Z350_ZEBRA_WARNING).toBe(assets.signs.Z293_ZEBRA);
    expect(requested.filter((u) => u.endsWith('z350-10.svg'))).toHaveLength(1);
    expect(requested[0].startsWith('/assets/')).toBe(true);
    expect(requested.some((u) => u.includes('//'))).toBe(false);
    expect(assets.cars).toHaveLength(0);
  });

  it('builds the road meshes with and without photo textures', () => {
    const world = createBerlinWorld(20260101);
    const plain = buildWorldMeshes(world.graph, worldTextures({ images: {}, signs: {}, cars: [], people: [] }));
    expect(plain.group.children.length).toBeGreaterThan(4);
    const image = document.createElement('img');
    const textures = worldTextures({ images: { asphalt: image, grass: image }, signs: {}, cars: [], people: [] });
    expect(textures.asphalt?.repeat.x).toBe(2);
    expect(textures.ground).toBeDefined();
    expect(textures.pavement).toBeUndefined();
    const photo = buildWorldMeshes(world.graph, textures);
    expect(photo.group.children.length).toBe(plain.group.children.length);
  });

  it('rasterises a sign drawing with the plate aspect ratio', () => {
    const svg = document.createElement('canvas');
    svg.width = 600;
    svg.height = 300;
    const canvas = rasteriseSign(svg, { width: 1.0, height: 0.5 });
    expect(canvas.width).toBe(512);
    expect(canvas.height).toBe(256);
  });
});

describe('Quaternius models', () => {
  it('scales cars to the simulation size, front along +x, on the ground', async () => {
    const car = prepareCar(await loadGlb(CAR_MODEL_FILES[0]), AGENT_SIZES.CAR.length, AGENT_SIZES.CAR.width);
    const box = new Box3().setFromObject(car.root);
    const size = box.getSize(new Vector3());
    expect(size.x).toBeCloseTo(AGENT_SIZES.CAR.length, 2);
    expect(size.z).toBeCloseTo(AGENT_SIZES.CAR.width, 2);
    expect(box.min.y).toBeCloseTo(0, 3);
    // Headlights sit at the front (+x).
    let headlightX = 0;
    car.root.traverse((o) => {
      if (o instanceof Mesh && (o.material as MeshStandardMaterial).name === 'Headlights') {
        headlightX = new Box3().setFromObject(o).getCenter(new Vector3()).x;
      }
    });
    expect(headlightX).toBeGreaterThan(1.5);
  });

  it('paints only the body and keeps indicator lamps on model cars', async () => {
    const car = prepareCar(await loadGlb(CAR_MODEL_FILES[1]), 4.4, 1.82);
    const red = carInstance(car, 0xff0000);
    const colours = new Map<string, number>();
    red.traverse((o) => {
      if (o instanceof Mesh) {
        const m = o.material as MeshStandardMaterial;
        colours.set(m.name, m.color.getHex());
      }
    });
    expect(colours.get('Windows')).not.toBe(0xff0000);
    expect([...colours.values()]).toContain(0xff0000);

    const visual = createVehicle('CAR', 0x123456, { cars: [car], people: [] });
    expect(visual.indicatorLeft).toHaveLength(2);
    expect(visual.indicatorRight).toHaveLength(2);
    expect(visual.brakeLights).toHaveLength(2);
    // Left indicators are on the left (-z) side.
    expect(visual.indicatorLeft[0].position.z).toBeLessThan(0);
  });

  it('instances parked model cars per part', async () => {
    const car = prepareCar(await loadGlb(CAR_MODEL_FILES[0]), 4.4, 1.82);
    const parked = [
      { id: 'p1', x: 0, z: 0, heading: 0, colour: 0x335577, hazard: false },
      { id: 'p2', x: 10, z: 0, heading: 1, colour: 0x775533, hazard: false },
    ];
    const parts = buildParkedCars(parked, [car]);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      expect(part).toBeInstanceOf(InstancedMesh);
      expect((part as InstancedMesh).count).toBe(2);
    }
    expect(buildParkedCars(parked, [])).toHaveLength(2);
  });

  it('scales people to 1.75 m and switches between idle and walk', async () => {
    const person = preparePerson(await loadGlb(PERSON_MODEL_FILES[0]));
    expect(person.walk).toBeDefined();
    expect(person.idle).toBeDefined();
    const height = new Box3().setFromObject(person.root).getSize(new Vector3()).y;
    expect(height).toBeCloseTo(1.75, 1);

    const instance = personInstance(person);
    expect(instance.mode).toBe('idle');
    animatePerson(instance, 1.4, 0.05);
    expect(instance.mode).toBe('walk');
    expect(instance.walk?.timeScale).toBeCloseTo(1, 5);
    animatePerson(instance, 0, 0.05);
    expect(instance.mode).toBe('idle');

    const visual = createVehicle('PEDESTRIAN', 0x3f5d8a, { cars: [], people: [person] });
    expect(visual.person).toBeDefined();
  });
});
