import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

function canvas(size: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas not available');
  return { c, ctx };
}

function finish(c: HTMLCanvasElement, repeat: number): Texture {
  const texture = new CanvasTexture(c);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function noise(ctx: CanvasRenderingContext2D, size: number, amount: number, alpha: number): void {
  for (let i = 0; i < amount; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = Math.random() * 2.4 + 0.3;
    const shade = Math.random() * 90 + 40;
    ctx.fillStyle = `rgba(${shade},${shade},${shade + 4},${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function asphaltTexture(): Texture {
  const { c, ctx } = canvas(256);
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(0, 0, 256, 256);
  noise(ctx, 256, 2600, 0.35);
  return finish(c, 8);
}

export function bikeLaneTexture(): Texture {
  const { c, ctx } = canvas(128);
  ctx.fillStyle = '#6b3b34';
  ctx.fillRect(0, 0, 128, 128);
  noise(ctx, 128, 500, 0.18);
  return finish(c, 6);
}

export function pavementTexture(): Texture {
  const { c, ctx } = canvas(256);
  ctx.fillStyle = '#9a9a93';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(60,60,60,0.35)';
  ctx.lineWidth = 2;
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const offset = (y / step) % 2 === 0 ? 0 : step / 2;
      ctx.strokeRect(x + offset, y, step, step);
    }
  }
  noise(ctx, 256, 900, 0.1);
  return finish(c, 10);
}

export function cobbleTexture(): Texture {
  const { c, ctx } = canvas(256);
  ctx.fillStyle = '#6f6a63';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 4; y < 256; y += 16) {
    for (let x = 4; x < 256; x += 16) {
      const o = (y / 16) % 2 === 0 ? 0 : 8;
      const shade = 90 + Math.random() * 45;
      ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 12})`;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x + o, y, 13, 13, 4);
      else ctx.rect(x + o, y, 13, 13);
      ctx.fill();
    }
  }
  return finish(c, 14);
}

export function grassTexture(): Texture {
  const { c, ctx } = canvas(128);
  ctx.fillStyle = '#5a6f4a';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) {
    const g = 70 + Math.random() * 60;
    ctx.fillStyle = `rgba(${g * 0.7},${g},${g * 0.6},0.5)`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 3);
  }
  return finish(c, 60);
}

/**
 * Berlin Altbau style facade: stucco with window rows and a shop front.
 * `plaster` is an optional photo (Poly Haven) blended over the base colour.
 */
export function facadeTexture(base: string, floors: number, shopFront = true, plaster?: CanvasImageSource): Texture {
  const size = 512;
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  if (plaster) {
    // 'overlay' keeps the base hue and adds the plaster's light and dark detail.
    ctx.globalCompositeOperation = 'overlay';
    ctx.drawImage(plaster, 0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    noise(ctx, size, 1200, 0.05);
  }
  const rows = floors;
  const cols = 4;
  const marginX = 26;
  const usableW = size - marginX * 2;
  const groundH = shopFront ? size / (rows + 1) : 0;
  const rowH = (size - groundH) / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const w = usableW / cols * 0.52;
      const h = rowH * 0.56;
      const x = marginX + (usableW / cols) * col + (usableW / cols - w) / 2;
      const y = r * rowH + (rowH - h) / 2 + 6;
      // Window frame
      ctx.fillStyle = '#efe9df';
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
      const lit = Math.random() < 0.18;
      ctx.fillStyle = lit ? '#ffd79a' : '#2a3038';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#efe9df';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w / 2, y + h);
      ctx.moveTo(x, y + h * 0.45);
      ctx.lineTo(x + w, y + h * 0.45);
      ctx.stroke();
      // Simple stucco cornice above the window
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x - 6, y - 10, w + 12, 5);
    }
  }
  if (shopFront) {
    const y = size - groundH;
    ctx.fillStyle = '#2f353c';
    ctx.fillRect(10, y + 10, size - 20, groundH - 18);
    ctx.fillStyle = '#c9d4de';
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(28 + i * (size / 3 - 10), y + 26, size / 3 - 56, groundH - 58);
    }
    ctx.fillStyle = '#b9472f';
    ctx.fillRect(10, y, size - 20, 16);
  }
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

export function roofTexture(): Texture {
  const { c, ctx } = canvas(128);
  ctx.fillStyle = '#4b4a48';
  ctx.fillRect(0, 0, 128, 128);
  noise(ctx, 128, 500, 0.12);
  return finish(c, 4);
}
