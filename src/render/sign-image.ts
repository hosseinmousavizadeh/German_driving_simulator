/** A decoded sign drawing (an <img> holding an SVG, or any canvas-drawable picture). */
export type SignImage = CanvasImageSource & { width: number; height: number };

/** Pixel width of signs rendered from the official SVG drawings. */
const WIDTH = 512;

/**
 * Rasterises an official sign drawing onto a canvas with the plate's aspect ratio,
 * centred and scaled to fit, so the texture maps 1:1 onto the sign plate.
 */
export function rasteriseSign(image: SignImage, plate: { width: number; height: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = Math.round((WIDTH * plate.height) / plate.width);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const w = image.width || canvas.width;
  const h = image.height || canvas.height;
  const fit = Math.min(canvas.width / w, canvas.height / h);
  const dw = w * fit;
  const dh = h * fit;
  ctx.drawImage(image, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
  return canvas;
}
