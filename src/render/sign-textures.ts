import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import type { SignKind } from '../world/types';
import { type SignImage, rasteriseSign } from './sign-image';
import {
  COLOURS,
  SIZE,
  arrow,
  bicycle,
  cancelBars,
  child,
  circle,
  clear,
  diamond,
  fillStroke,
  houseAndCar,
  motorway,
  octagon,
  pedestrian,
  rect,
  roundaboutPictogram,
  roundedTriangle,
  text,
  train,
  zebraPictogram,
} from './sign-draw';

export interface SignLook {
  /** Plate width in metres. */
  width: number;
  height: number;
  /** Height of the plate centre above the ground. */
  mount: number;
}

const DEFAULT_LOOK: SignLook = { width: 0.75, height: 0.75, mount: 2.3 };

export const SIGN_LOOKS: Partial<Record<SignKind, SignLook>> = {
  Z310_TOWN_START: { width: 1.9, height: 0.62, mount: 2.1 },
  Z311_TOWN_END: { width: 1.9, height: 0.62, mount: 2.1 },
  Z274_1_ZONE30_START: { width: 0.84, height: 1.12, mount: 2.3 },
  Z274_2_ZONE30_END: { width: 0.84, height: 1.12, mount: 2.3 },
  Z325_1_LIVING_STREET_START: { width: 0.84, height: 1.12, mount: 2.3 },
  Z325_2_LIVING_STREET_END: { width: 0.84, height: 1.12, mount: 2.3 },
  Z220_ONE_WAY: { width: 1.0, height: 0.5, mount: 2.4 },
  Z330_AUTOBAHN: { width: 0.9, height: 0.68, mount: 2.5 },
  Z201_ANDREASKREUZ: { width: 1.1, height: 1.1, mount: 2.0 },
  Z720_GREEN_ARROW: { width: 0.42, height: 0.42, mount: 2.9 },
  Z1002_BENT_PRIORITY: { width: 0.72, height: 0.42, mount: 1.85 },
  Z224_BUS_STOP: { width: 0.66, height: 0.66, mount: 2.4 },
  Z350_ZEBRA_WARNING: { width: 0.84, height: 0.84, mount: 2.3 },
  Z306_PRIORITY_ROAD: { width: 0.76, height: 0.76, mount: 2.35 },
  Z206_STOP: { width: 0.78, height: 0.78, mount: 2.3 },
};

export function signLook(kind: SignKind): SignLook {
  return SIGN_LOOKS[kind] ?? DEFAULT_LOOK;
}

const cache = new Map<string, Texture>();

function draw(kind: SignKind, value?: number, label?: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  clear(ctx);

  switch (kind) {
    case 'Z205_GIVE_WAY':
      roundedTriangle(ctx, false);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 26);
      break;
    case 'Z206_STOP':
      octagon(ctx);
      fillStroke(ctx, COLOURS.red, COLOURS.white, 12);
      text(ctx, 'STOP', SIZE / 2, 74, COLOURS.white, '800');
      break;
    case 'Z306_PRIORITY_ROAD':
      diamond(ctx, 6);
      fillStroke(ctx, COLOURS.white, COLOURS.black, 10);
      diamond(ctx, 30);
      fillStroke(ctx, COLOURS.yellow);
      break;
    case 'Z301_PRIORITY_AT_JUNCTION':
      roundedTriangle(ctx, true);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      ctx.fillStyle = COLOURS.black;
      ctx.fillRect(SIZE / 2 - 11, 92, 22, 110);
      ctx.fillRect(66, 126, 124, 15);
      break;
    case 'Z102_RIGHT_BEFORE_LEFT':
      roundedTriangle(ctx, true);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      ctx.fillStyle = COLOURS.black;
      ctx.fillRect(SIZE / 2 - 10, 96, 20, 104);
      ctx.fillRect(68, 138, 120, 20);
      break;
    case 'Z215_ROUNDABOUT':
      circle(ctx);
      fillStroke(ctx, COLOURS.blue);
      roundaboutPictogram(ctx);
      break;
    case 'Z220_ONE_WAY':
      rect(ctx, 236, 118, 8);
      fillStroke(ctx, COLOURS.blue);
      ctx.save();
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-SIZE / 2, -SIZE / 2);
      arrow(ctx, COLOURS.white, 0, 0.72);
      ctx.restore();
      break;
    case 'Z267_NO_ENTRY':
      circle(ctx);
      fillStroke(ctx, COLOURS.red);
      ctx.fillStyle = COLOURS.white;
      ctx.fillRect(44, SIZE / 2 - 24, SIZE - 88, 48);
      break;
    case 'Z274_SPEED_LIMIT':
      circle(ctx);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 30);
      text(ctx, String(value ?? 50), SIZE / 2 + 4, 126, COLOURS.black, '800');
      break;
    case 'Z278_SPEED_LIMIT_END':
      circle(ctx);
      fillStroke(ctx, COLOURS.white, COLOURS.grey, 18);
      text(ctx, String(value ?? 50), SIZE / 2 + 4, 126, COLOURS.grey, '800');
      cancelBars(ctx);
      break;
    case 'Z274_1_ZONE30_START':
    case 'Z274_2_ZONE30_END': {
      rect(ctx, 200, 248, 10);
      fillStroke(ctx, COLOURS.white, COLOURS.black, 8);
      const ending = kind === 'Z274_2_ZONE30_END';
      ctx.save();
      ctx.translate(0, -24);
      ctx.scale(0.62, 0.62);
      ctx.translate(SIZE * 0.3, SIZE * 0.3);
      circle(ctx);
      fillStroke(ctx, COLOURS.white, ending ? COLOURS.grey : COLOURS.red, 30);
      text(ctx, '30', SIZE / 2 + 4, 130, ending ? COLOURS.grey : COLOURS.black, '800');
      ctx.restore();
      text(ctx, 'ZONE', 196, 54, ending ? COLOURS.grey : COLOURS.black, '800');
      if (ending) cancelBars(ctx);
      break;
    }
    case 'Z325_1_LIVING_STREET_START':
    case 'Z325_2_LIVING_STREET_END':
      rect(ctx, 200, 248, 10);
      fillStroke(ctx, COLOURS.blue);
      houseAndCar(ctx, COLOURS.white);
      if (kind === 'Z325_2_LIVING_STREET_END') {
        ctx.strokeStyle = COLOURS.red;
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(40, 220);
        ctx.lineTo(216, 36);
        ctx.stroke();
      }
      break;
    case 'Z310_TOWN_START':
    case 'Z311_TOWN_END': {
      rect(ctx, 248, 84, 6);
      fillStroke(ctx, COLOURS.yellow, COLOURS.black, 6);
      const name = label ?? 'Berlin-Neukölln';
      ctx.fillStyle = COLOURS.black;
      ctx.font = '700 38px "Arial Narrow", Arial, sans-serif';
      ctx.fillText(name, SIZE / 2, SIZE / 2 + 2);
      if (kind === 'Z311_TOWN_END') {
        ctx.strokeStyle = COLOURS.red;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(14, SIZE / 2 + 40);
        ctx.lineTo(SIZE - 14, SIZE / 2 - 40);
        ctx.stroke();
      }
      break;
    }
    case 'Z237_BICYCLE_PATH':
      circle(ctx);
      fillStroke(ctx, COLOURS.blue);
      bicycle(ctx, COLOURS.white, 0.78);
      break;
    case 'Z239_FOOTPATH':
      circle(ctx);
      fillStroke(ctx, COLOURS.blue);
      pedestrian(ctx, COLOURS.white, 0.9);
      break;
    case 'Z240_SHARED_PATH':
      circle(ctx);
      fillStroke(ctx, COLOURS.blue);
      ctx.save();
      ctx.translate(0, -44);
      bicycle(ctx, COLOURS.white, 0.5);
      ctx.restore();
      ctx.strokeStyle = COLOURS.white;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(52, SIZE / 2 + 6);
      ctx.lineTo(SIZE - 52, SIZE / 2 + 6);
      ctx.stroke();
      ctx.save();
      ctx.translate(0, 58);
      pedestrian(ctx, COLOURS.white, 0.5);
      ctx.restore();
      break;
    case 'Z244_1_BICYCLE_ROAD':
      rect(ctx, 220, 220, 10);
      fillStroke(ctx, COLOURS.blue);
      bicycle(ctx, COLOURS.white, 0.7);
      text(ctx, 'FAHRRAD', 44, 34, COLOURS.white, '800');
      text(ctx, 'STRASSE', 216, 34, COLOURS.white, '800');
      break;
    case 'Z350_ZEBRA_WARNING':
    case 'Z293_ZEBRA':
      rect(ctx, 232, 232, 8);
      fillStroke(ctx, COLOURS.blue);
      zebraPictogram(ctx);
      break;
    case 'Z201_ANDREASKREUZ':
      ctx.save();
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = COLOURS.white;
      ctx.fillRect(-120, -22, 240, 44);
      ctx.fillStyle = COLOURS.red;
      ctx.fillRect(-120, -22, 46, 44);
      ctx.fillRect(74, -22, 46, 44);
      ctx.restore();
      ctx.save();
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = COLOURS.white;
      ctx.fillRect(-120, -22, 240, 44);
      ctx.fillStyle = COLOURS.red;
      ctx.fillRect(-120, -22, 46, 44);
      ctx.fillRect(74, -22, 46, 44);
      ctx.restore();
      break;
    case 'Z151_LEVEL_CROSSING_WARNING':
      roundedTriangle(ctx, true);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      train(ctx, COLOURS.black);
      break;
    case 'Z720_GREEN_ARROW':
      rect(ctx, 236, 236, 6);
      fillStroke(ctx, COLOURS.black);
      ctx.save();
      ctx.translate(SIZE / 2, SIZE / 2);
      ctx.rotate(Math.PI / 2);
      ctx.translate(-SIZE / 2, -SIZE / 2);
      arrow(ctx, '#2ecc71', 0, 0.78);
      ctx.restore();
      break;
    case 'Z224_BUS_STOP':
      rect(ctx, 220, 220, 10);
      fillStroke(ctx, COLOURS.yellow, COLOURS.black, 8);
      circle(ctx, 78);
      fillStroke(ctx, COLOURS.yellow, COLOURS.green, 16);
      text(ctx, 'H', SIZE / 2, 110, COLOURS.green, '800');
      break;
    case 'Z330_AUTOBAHN':
    case 'Z448_AUTOBAHN_DIRECTION':
      rect(ctx, 236, 180, 8);
      fillStroke(ctx, COLOURS.blue);
      motorway(ctx, COLOURS.white);
      break;
    case 'Z331_KRAFTFAHRSTRASSE':
      rect(ctx, 220, 220, 10);
      fillStroke(ctx, COLOURS.blue);
      ctx.fillStyle = COLOURS.white;
      ctx.beginPath();
      ctx.moveTo(60, 150);
      ctx.lineTo(84, 104);
      ctx.lineTo(176, 104);
      ctx.lineTo(196, 150);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(90, 158, 16, 0, Math.PI * 2);
      ctx.arc(170, 158, 16, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'Z138_CYCLISTS_WARNING':
      roundedTriangle(ctx, true);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      bicycle(ctx, COLOURS.black, 0.62);
      break;
    case 'Z136_CHILDREN_WARNING':
      roundedTriangle(ctx, true);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      child(ctx, COLOURS.black);
      break;
    case 'Z1002_BENT_PRIORITY':
      rect(ctx, 240, 140, 6);
      fillStroke(ctx, COLOURS.white, COLOURS.black, 8);
      ctx.strokeStyle = COLOURS.black;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(44, SIZE / 2 + 44);
      ctx.lineTo(44, SIZE / 2);
      ctx.lineTo(212, SIZE / 2);
      ctx.stroke();
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(44, SIZE / 2 - 44);
      ctx.lineTo(44, SIZE / 2 - 6);
      ctx.moveTo(124, SIZE / 2 + 46);
      ctx.lineTo(124, SIZE / 2 + 8);
      ctx.stroke();
      break;
    case 'Z286_NO_STOPPING':
      circle(ctx);
      fillStroke(ctx, COLOURS.blue, COLOURS.red, 26);
      ctx.strokeStyle = COLOURS.red;
      ctx.lineWidth = 24;
      ctx.beginPath();
      ctx.moveTo(66, 190);
      ctx.lineTo(190, 66);
      ctx.stroke();
      break;
    case 'Z314_PARKING':
      rect(ctx, 220, 220, 10);
      fillStroke(ctx, COLOURS.blue);
      text(ctx, 'P', SIZE / 2 + 6, 170, COLOURS.white, '800');
      break;
    default:
      circle(ctx);
      fillStroke(ctx, COLOURS.white, COLOURS.red, 24);
      break;
  }
  return canvas;
}

/**
 * Sign plate texture. With `image` (an official StVO drawing) that picture is used;
 * otherwise the sign is drawn procedurally. Signs carrying a number or a place name
 * have no entry in SIGN_FILES, so they are always drawn here with `value` and `label`.
 */
export function signTexture(
  kind: SignKind,
  value?: number,
  label?: string,
  image?: SignImage,
): Texture {
  const key = `${kind}|${value ?? ''}|${label ?? ''}|${image ? 'svg' : 'canvas'}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const texture = new CanvasTexture(image ? rasteriseSign(image, signLook(kind)) : draw(kind, value, label));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  cache.set(key, texture);
  return texture;
}
