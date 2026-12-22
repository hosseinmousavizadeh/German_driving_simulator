/** Canvas drawing primitives for German traffic signs (all drawn from scratch). */

export const SIZE = 256;

export const COLOURS = {
  red: '#c8102e',
  white: '#f7f7f7',
  black: '#101418',
  yellow: '#f5c518',
  blue: '#0b4f9e',
  green: '#007a3d',
  grey: '#8b9199',
};

export function clear(ctx: CanvasRenderingContext2D): void {
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
}

function polygon(ctx: CanvasRenderingContext2D, points: [number, number][]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

export function roundedTriangle(ctx: CanvasRenderingContext2D, up: boolean, inset = 10): void {
  const r = 18;
  const a: [number, number] = up ? [SIZE / 2, inset] : [inset, inset + 14];
  const b: [number, number] = up ? [SIZE - inset, SIZE - inset - 10] : [SIZE - inset, inset + 14];
  const c: [number, number] = up ? [inset, SIZE - inset - 10] : [SIZE / 2, SIZE - inset];
  ctx.beginPath();
  ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  ctx.arcTo(b[0], b[1], c[0], c[1], r);
  ctx.arcTo(c[0], c[1], a[0], a[1], r);
  ctx.arcTo(a[0], a[1], b[0], b[1], r);
  ctx.closePath();
}

export function octagon(ctx: CanvasRenderingContext2D, inset = 8): void {
  const s = SIZE - inset * 2;
  const k = s * 0.293;
  const points: [number, number][] = [
    [inset + k, inset],
    [inset + s - k, inset],
    [inset + s, inset + k],
    [inset + s, inset + s - k],
    [inset + s - k, inset + s],
    [inset + k, inset + s],
    [inset, inset + s - k],
    [inset, inset + k],
  ];
  polygon(ctx, points);
}

export function diamond(ctx: CanvasRenderingContext2D, inset = 10): void {
  const r = 14;
  const c = SIZE / 2;
  const d = SIZE / 2 - inset;
  ctx.beginPath();
  ctx.moveTo(c, c - d + r);
  ctx.arcTo(c + d, c, c, c + d, r);
  ctx.arcTo(c, c + d, c - d, c, r);
  ctx.arcTo(c - d, c, c, c - d, r);
  ctx.arcTo(c, c - d, c + d, c, r);
  ctx.closePath();
}

export function circle(ctx: CanvasRenderingContext2D, radius = SIZE / 2 - 8): void {
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, radius, 0, Math.PI * 2);
  ctx.closePath();
}

export function rect(ctx: CanvasRenderingContext2D, w: number, h: number, radius = 10): void {
  const x = (SIZE - w) / 2;
  const y = (SIZE - h) / 2;
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function fillStroke(ctx: CanvasRenderingContext2D, fill: string, stroke?: string, width = 16): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  y: number,
  size: number,
  colour = COLOURS.black,
  weight = '700',
): void {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px "DIN Alternate", "Arial Narrow", Arial, sans-serif`;
  ctx.fillText(value, SIZE / 2, y);
}

/** Diagonal grey bars used by the "end of restriction" signs. */
export function cancelBars(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.strokeStyle = COLOURS.grey;
  ctx.lineWidth = 9;
  for (let i = -SIZE; i < SIZE; i += 26) {
    ctx.beginPath();
    ctx.moveTo(SIZE * 0.14 + i, SIZE * 0.86);
    ctx.lineTo(SIZE * 0.86 + i, SIZE * 0.14);
    ctx.stroke();
  }
  ctx.restore();
}

export function bicycle(ctx: CanvasRenderingContext2D, colour: string, scale = 1): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2 + 10 * scale);
  ctx.scale(scale, scale);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(-46, 22, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(52, 22, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(-46, 22);
  ctx.lineTo(-6, -24);
  ctx.lineTo(40, -24);
  ctx.lineTo(52, 22);
  ctx.moveTo(-6, -24);
  ctx.lineTo(10, 22);
  ctx.lineTo(52, 22);
  ctx.moveTo(-18, -34);
  ctx.lineTo(6, -34);
  ctx.stroke();
  ctx.restore();
}

export function pedestrian(ctx: CanvasRenderingContext2D, colour: string, scale = 1, dx = 0): void {
  ctx.save();
  ctx.translate(SIZE / 2 + dx, SIZE / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(0, -56, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.moveTo(0, -36);
  ctx.lineTo(0, 10);
  ctx.moveTo(0, 10);
  ctx.lineTo(-22, 62);
  ctx.moveTo(0, 10);
  ctx.lineTo(24, 58);
  ctx.moveTo(-2, -26);
  ctx.lineTo(-30, 6);
  ctx.moveTo(-2, -26);
  ctx.lineTo(26, -2);
  ctx.stroke();
  ctx.restore();
}

export function child(ctx: CanvasRenderingContext2D, colour: string): void {
  pedestrian(ctx, colour, 0.62, 26);
  ctx.save();
  ctx.translate(SIZE / 2 - 34, SIZE / 2 + 6);
  ctx.scale(0.42, 0.42);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(0, -56, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.moveTo(0, -36);
  ctx.lineTo(0, 16);
  ctx.moveTo(0, 16);
  ctx.lineTo(-20, 64);
  ctx.moveTo(0, 16);
  ctx.lineTo(22, 60);
  ctx.moveTo(0, -24);
  ctx.lineTo(34, -40);
  ctx.stroke();
  ctx.restore();
}

export function arrow(ctx: CanvasRenderingContext2D, colour: string, rotation = 0, scale = 1): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);
  ctx.fillStyle = colour;
  polygon(ctx, [
    [-18, 70],
    [-18, -18],
    [-52, -18],
    [0, -78],
    [52, -18],
    [18, -18],
    [18, 70],
  ]);
  ctx.fill();
  ctx.restore();
}

export function train(ctx: CanvasRenderingContext2D, colour: string): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2 + 18);
  ctx.fillStyle = colour;
  ctx.fillRect(-54, -26, 74, 34);
  ctx.fillRect(16, -8, 38, 16);
  ctx.beginPath();
  ctx.arc(-34, 16, 13, 0, Math.PI * 2);
  ctx.arc(6, 16, 13, 0, Math.PI * 2);
  ctx.arc(40, 14, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-46, -44, 14, 18);
  ctx.restore();
}

export function motorway(ctx: CanvasRenderingContext2D, colour: string): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(-54, 70);
  ctx.lineTo(-54, 0);
  ctx.quadraticCurveTo(-54, -54, 0, -62);
  ctx.quadraticCurveTo(54, -54, 54, 0);
  ctx.lineTo(54, 70);
  ctx.stroke();
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(0, 70);
  ctx.stroke();
  ctx.restore();
}

export function houseAndCar(ctx: CanvasRenderingContext2D, colour: string): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.fillStyle = colour;
  // House
  polygon(ctx, [
    [-86, 10],
    [-86, -30],
    [-58, -56],
    [-30, -30],
    [-30, 10],
  ]);
  ctx.fill();
  // Car
  ctx.beginPath();
  ctx.moveTo(-6, 6);
  ctx.lineTo(6, -14);
  ctx.lineTo(44, -14);
  ctx.lineTo(56, 6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(10, 10, 9, 0, Math.PI * 2);
  ctx.arc(44, 10, 9, 0, Math.PI * 2);
  ctx.fill();
  // Child with a ball
  ctx.save();
  ctx.translate(-4, 52);
  ctx.scale(0.4, 0.4);
  ctx.beginPath();
  ctx.arc(0, -56, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(0, -36);
  ctx.lineTo(0, 20);
  ctx.moveTo(0, 20);
  ctx.lineTo(-26, 64);
  ctx.moveTo(0, 20);
  ctx.lineTo(26, 64);
  ctx.moveTo(0, -20);
  ctx.lineTo(40, -44);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(48, 44, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function zebraPictogram(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = COLOURS.white;
  for (let i = 0; i < 4; i++) ctx.fillRect(56 + i * 36, 150, 20, 70);
  ctx.restore();
  pedestrian(ctx, COLOURS.white, 0.78, -24);
}

export function roundaboutPictogram(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.strokeStyle = COLOURS.white;
  ctx.lineWidth = 17;
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / 3);
    ctx.beginPath();
    ctx.arc(0, 0, 52, -1.75, -0.35);
    ctx.stroke();
    ctx.beginPath();
    const a = -0.35;
    const tipX = Math.cos(a) * 52;
    const tipY = Math.sin(a) * 52;
    ctx.translate(tipX, tipY);
    ctx.rotate(a + Math.PI / 2);
    ctx.moveTo(-17, -6);
    ctx.lineTo(17, -6);
    ctx.lineTo(0, 26);
    ctx.closePath();
    ctx.fillStyle = COLOURS.white;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
