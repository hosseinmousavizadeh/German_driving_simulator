import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetFetcher, ModelAsset } from './assets';

/** Browser implementation of AssetFetcher: <img> for pictures and SVGs, GLTFLoader for models. */
export function browserFetcher(): AssetFetcher {
  const gltf = new GLTFLoader();
  return {
    image(url: string): Promise<HTMLImageElement> {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`could not load ${url}`));
        image.src = url;
      });
    },
    async model(url: string): Promise<ModelAsset> {
      const result = await gltf.loadAsync(url);
      return { scene: result.scene, animations: result.animations };
    },
  };
}
