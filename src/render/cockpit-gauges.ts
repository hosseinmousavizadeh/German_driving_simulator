import { CanvasTexture, SRGBColorSpace } from 'three';

/** What the instrument cluster shows. */
export interface GaugeState {
  speedKmh: number;
  rpm: number;
  gear: string;
  /** Indicator lamps as they are lit right now (already blinking). */
  leftLamp: boolean;
  rightLamp: boolean;
  handbrake: boolean;
}

const W = 512;
const H = 200;
const MAX_SPEED = 220;
const MAX_RPM = 7000;
/** Dial sweep: from 225 degrees (bottom left) clockwise to -45 degrees (bottom right). */
const START = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;

function dial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  value: number,
  max: number,
  step: number,
  label: (v: number) => string,
  redFrom?: number,
): void {
  ctx.fillStyle = '#07090c';
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a4048';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (redFrom !== undefined) {
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 4, START + (redFrom / max) * SWEEP, START + SWEEP);
    ctx.stroke();
  }
  ctx.fillStyle = '#d9dee4';
  ctx.strokeStyle = '#d9dee4';
  ctx.font = '600 13px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= max; v += step / 2) {
    const a = START + (v / max) * SWEEP;
    const major = v % step === 0;
    const inner = r - (major ? 14 : 8);
    ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
    ctx.stroke();
    if (major) ctx.fillText(label(v), cx + Math.cos(a) * (r - 27), cy + Math.sin(a) * (r - 27));
  }
  const a = START + (Math.min(Math.max(value, 0), max) / max) * SWEEP;
  ctx.strokeStyle = '#ff5a1f';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10);
  ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
  ctx.stroke();
  ctx.fillStyle = '#2a2f36';
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.fill();
}

function arrowLamp(ctx: CanvasRenderingContext2D, x: number, y: number, dir: -1 | 1, on: boolean): void {
  ctx.fillStyle = on ? '#2ee86b' : '#16301f';
  ctx.beginPath();
  ctx.moveTo(x + dir * 14, y);
  ctx.lineTo(x, y - 11);
  ctx.lineTo(x, y - 5);
  ctx.lineTo(x - dir * 12, y - 5);
  ctx.lineTo(x - dir * 12, y + 5);
  ctx.lineTo(x, y + 5);
  ctx.lineTo(x, y + 11);
  ctx.closePath();
  ctx.fill();
}

/** Speedometer, rev counter, gear and warning lamps on one canvas texture. */
export class InstrumentCluster {
  readonly texture: CanvasTexture;
  private canvas: HTMLCanvasElement;
  private last = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** Redraws only when something visible changed. */
  update(state: GaugeState): void {
    const key = [
      Math.round(state.speedKmh),
      Math.round(state.rpm / 50),
      state.gear,
      state.leftLamp,
      state.rightLamp,
      state.handbrake,
    ].join('|');
    if (key === this.last) return;
    this.last = key;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0d1014';
    ctx.fillRect(0, 0, W, H);
    dial(ctx, 130, 104, 88, state.rpm, MAX_RPM, 1000, (v) => String(v / 1000), 6000);
    dial(ctx, 382, 104, 88, state.speedKmh, MAX_SPEED, 20, (v) => String(v));
    // Centre display: digital speed and gear.
    ctx.fillStyle = '#0a1a24';
    ctx.fillRect(226, 70, 60, 70);
    ctx.fillStyle = '#e8f4ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 22px Arial, sans-serif';
    ctx.fillText(String(Math.round(state.speedKmh)), 256, 92);
    ctx.font = '600 10px Arial, sans-serif';
    ctx.fillText('km/h', 256, 108);
    ctx.font = '700 20px Arial, sans-serif';
    ctx.fillStyle = '#7fd1ff';
    ctx.fillText(state.gear, 256, 128);
    arrowLamp(ctx, 236, 30, -1, state.leftLamp);
    arrowLamp(ctx, 276, 30, 1, state.rightLamp);
    if (state.handbrake) {
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(256, 168, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ff3b30';
      ctx.font = '700 14px Arial, sans-serif';
      ctx.fillText('P', 256, 169);
    }
    this.texture.needsUpdate = true;
  }
}
