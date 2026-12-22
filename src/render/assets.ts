import type { AnimationClip, Group } from 'three';
import type { SignKind } from '../world/types';

/**
 * Optional external art (see public/media/CREDITS.md). Every file here is
 * optional: if one fails to load, the renderer falls back to the procedural
 * look for that item. Rules, AI and grading never see any of this.
 */

/** Poly Haven textures (CC0), 1k JPG, relative to the asset root. */
export const TEXTURE_FILES = {
  asphalt: 'polyhaven/asphalt_04_diff_1k.jpg',
  asphaltNormal: 'polyhaven/asphalt_04_nor_gl_1k.jpg',
  pavement: 'polyhaven/concrete_pavement_diff_1k.jpg',
  pavementNormal: 'polyhaven/concrete_pavement_nor_gl_1k.jpg',
  plaster: 'polyhaven/plaster_grey_04_diff_1k.jpg',
  grass: 'polyhaven/sparse_grass_diff_1k.jpg',
} as const;

export type TextureKey = keyof typeof TEXTURE_FILES;

/** Quaternius models (CC0) from the Cars pack and the animated people packs. */
export const CAR_MODEL_FILES = [
  'models/car-normal-1.glb',
  'models/car-normal-2.glb',
  'models/car-suv.glb',
] as const;

export const PERSON_MODEL_FILES = [
  'models/person-man.glb',
  'models/person-woman.glb',
  'models/person-woman-casual.glb',
] as const;

/**
 * Official StVO sign drawings from Wikimedia Commons (public domain).
 * Signs with a variable number or text (Zeichen 274, 278, 310, 311, 1002 ...)
 * are not listed and stay procedurally drawn.
 */
export const SIGN_FILES: Partial<Record<SignKind, string>> = {
  Z205_GIVE_WAY: 'signs/z205.svg',
  Z206_STOP: 'signs/z206.svg',
  Z301_PRIORITY_AT_JUNCTION: 'signs/z301.svg',
  Z306_PRIORITY_ROAD: 'signs/z306.svg',
  Z102_RIGHT_BEFORE_LEFT: 'signs/z102.svg',
  Z215_ROUNDABOUT: 'signs/z215.svg',
  Z220_ONE_WAY: 'signs/z220-20.svg',
  Z267_NO_ENTRY: 'signs/z267.svg',
  Z274_1_ZONE30_START: 'signs/z274_1.svg',
  Z274_2_ZONE30_END: 'signs/z274_2.svg',
  Z325_1_LIVING_STREET_START: 'signs/z325_1.svg',
  Z325_2_LIVING_STREET_END: 'signs/z325_2.svg',
  Z244_1_BICYCLE_ROAD: 'signs/z244_1.svg',
  Z237_BICYCLE_PATH: 'signs/z237.svg',
  Z239_FOOTPATH: 'signs/z239.svg',
  Z240_SHARED_PATH: 'signs/z240.svg',
  Z293_ZEBRA: 'signs/z350-10.svg',
  Z350_ZEBRA_WARNING: 'signs/z350-10.svg',
  Z201_ANDREASKREUZ: 'signs/z201-50.svg',
  Z151_LEVEL_CROSSING_WARNING: 'signs/z151.svg',
  Z720_GREEN_ARROW: 'signs/z720.svg',
  Z224_BUS_STOP: 'signs/z224.svg',
  Z330_AUTOBAHN: 'signs/z330_1.svg',
  Z331_KRAFTFAHRSTRASSE: 'signs/z331_1.svg',
  Z138_CYCLISTS_WARNING: 'signs/z138-10.svg',
  Z136_CHILDREN_WARNING: 'signs/z136-10.svg',
  Z286_NO_STOPPING: 'signs/z286.svg',
  Z314_PARKING: 'signs/z314.svg',
};

export const ENGINE_WORKLET_FILE = 'audio/engine_sound_generator_worklet.js';

export interface ModelAsset {
  scene: Group;
  animations: AnimationClip[];
}

export interface RenderAssets {
  images: Partial<Record<TextureKey, HTMLImageElement>>;
  signs: Partial<Record<SignKind, HTMLImageElement>>;
  cars: ModelAsset[];
  people: ModelAsset[];
}

export const NO_ASSETS: RenderAssets = { images: {}, signs: {}, cars: [], people: [] };

/** How files are fetched; injectable so the fallbacks can be tested without a browser. */
export interface AssetFetcher {
  image(url: string): Promise<HTMLImageElement>;
  model(url: string): Promise<ModelAsset>;
}

export interface AssetReport {
  loaded: number;
  failed: string[];
}

/** Loads every optional asset in parallel. Never rejects; failures are listed in the report. */
export async function loadRenderAssets(
  root: string,
  fetcher: AssetFetcher,
): Promise<{ assets: RenderAssets; report: AssetReport }> {
  const report: AssetReport = { loaded: 0, failed: [] };
  const url = (file: string): string => `${root.replace(/\/?$/, '/')}${file}`;
  const attempt = async <T>(file: string, load: (u: string) => Promise<T>): Promise<T | undefined> => {
    try {
      const value = await load(url(file));
      report.loaded += 1;
      return value;
    } catch {
      report.failed.push(file);
      return undefined;
    }
  };

  const textureKeys = Object.keys(TEXTURE_FILES) as TextureKey[];
  const signKinds = Object.keys(SIGN_FILES) as SignKind[];
  const signCache = new Map<string, Promise<HTMLImageElement | undefined>>();
  const signFor = (file: string): Promise<HTMLImageElement | undefined> => {
    let pending = signCache.get(file);
    if (!pending) {
      pending = attempt(file, (u) => fetcher.image(u));
      signCache.set(file, pending);
    }
    return pending;
  };

  const [textures, signs, cars, people] = await Promise.all([
    Promise.all(textureKeys.map((key) => attempt(TEXTURE_FILES[key], (u) => fetcher.image(u)))),
    Promise.all(signKinds.map((kind) => signFor(SIGN_FILES[kind] as string))),
    Promise.all(CAR_MODEL_FILES.map((file) => attempt(file, (u) => fetcher.model(u)))),
    Promise.all(PERSON_MODEL_FILES.map((file) => attempt(file, (u) => fetcher.model(u)))),
  ]);

  const assets: RenderAssets = { images: {}, signs: {}, cars: [], people: [] };
  textureKeys.forEach((key, i) => {
    if (textures[i]) assets.images[key] = textures[i];
  });
  signKinds.forEach((kind, i) => {
    if (signs[i]) assets.signs[kind] = signs[i];
  });
  assets.cars = cars.filter((m): m is ModelAsset => m !== undefined);
  assets.people = people.filter((m): m is ModelAsset => m !== undefined);
  return { assets, report };
}
