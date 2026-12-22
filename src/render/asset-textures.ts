import { NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import type { RenderAssets } from './assets';

/** Ground textures for buildWorldMeshes. Missing entries use the procedural textures. */
export interface WorldTextures {
  asphalt?: Texture;
  asphaltNormal?: Texture;
  pavement?: Texture;
  pavementNormal?: Texture;
  grass?: Texture;
  /** Same grass picture, tiled for the 9 km ground plane. */
  ground?: Texture;
}

/*
 * Repeat factors. Road ribbons span u = 0..1 across the carriageway and
 * v = 0.12 per metre along it (MeshBuilder.ribbon), so one v unit is 8.3 m.
 */
/** asphalt_04 covers 4 m: about 2 tiles per v unit and across a 7-9 m road. */
const ASPHALT_REPEAT = { u: 2, v: 2 };
/** concrete_pavement covers 1.8 m; a pavement is about 3 m wide. */
const PAVEMENT_REPEAT = { u: 1.7, v: 4.6 };
/** sparse_grass covers 2 m; island discs use 12.5 m per uv unit. */
const GRASS_REPEAT = 6;
/** The ground plane is 9000 m with uv 0..1: 4 m tiles. */
const GROUND_REPEAT = 2250;

function photo(image: HTMLImageElement, u: number, v: number, colour: boolean): Texture {
  const texture = new Texture(image);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(u, v);
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function worldTextures(assets: RenderAssets): WorldTextures {
  const { images } = assets;
  const out: WorldTextures = {};
  if (images.asphalt) out.asphalt = photo(images.asphalt, ASPHALT_REPEAT.u, ASPHALT_REPEAT.v, true);
  if (images.asphaltNormal && out.asphalt) {
    out.asphaltNormal = photo(images.asphaltNormal, ASPHALT_REPEAT.u, ASPHALT_REPEAT.v, false);
  }
  if (images.pavement) out.pavement = photo(images.pavement, PAVEMENT_REPEAT.u, PAVEMENT_REPEAT.v, true);
  if (images.pavementNormal && out.pavement) {
    out.pavementNormal = photo(images.pavementNormal, PAVEMENT_REPEAT.u, PAVEMENT_REPEAT.v, false);
  }
  if (images.grass) {
    out.grass = photo(images.grass, GRASS_REPEAT, GRASS_REPEAT, true);
    out.ground = photo(images.grass, GROUND_REPEAT, GROUND_REPEAT, true);
  }
  return out;
}
