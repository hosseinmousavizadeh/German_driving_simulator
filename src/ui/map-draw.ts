import type { Vec2 } from '../core/math';
import type { JunctionControl, WorldGraph } from '../world/types';

export const CONTROL_COLOURS: Record<JunctionControl, string> = {
  TRAFFIC_LIGHT: '#ff6b6b',
  TRAFFIC_LIGHT_OFF: '#ffa94d',
  PRIORITY_SIGNED: '#ffd43b',
  RIGHT_BEFORE_LEFT: '#4dabf7',
  ROUNDABOUT: '#9775fa',
  EXIT_FROM_PROPERTY: '#20c997',
  LINK: '#495057',
};

export const CONTROL_LABELS: Record<JunctionControl, string> = {
  TRAFFIC_LIGHT: 'Lichtzeichenanlage',
  TRAFFIC_LIGHT_OFF: 'Ampel aus / gelb blinkend',
  PRIORITY_SIGNED: 'Vorfahrt geregelt (205/206/306)',
  RIGHT_BEFORE_LEFT: 'Rechts vor links',
  ROUNDABOUT: 'Kreisverkehr',
  EXIT_FROM_PROPERTY: 'Grundstücks-/Parkplatzausfahrt',
  LINK: 'Verbindungspunkt',
};

export interface MapView {
  centre: Vec2;
  /** Pixels per metre. */
  scale: number;
  width: number;
  height: number;
  rotate?: number;
}

function project(point: Vec2, view: MapView): { x: number; y: number } {
  let dx = point.x - view.centre.x;
  let dz = point.z - view.centre.z;
  if (view.rotate) {
    const cos = Math.cos(view.rotate);
    const sin = Math.sin(view.rotate);
    const rx = dx * cos - dz * sin;
    const rz = dx * sin + dz * cos;
    dx = rx;
    dz = rz;
  }
  return { x: view.width / 2 + dx * view.scale, y: view.height / 2 + dz * view.scale };
}

/** Draws the lane network, coloured by junction control type. */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  graph: WorldGraph,
  view: MapView,
  options: { showControls?: boolean; lineWidth?: number } = {},
): void {
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = '#10141a';
  ctx.fillRect(0, 0, view.width, view.height);

  ctx.lineCap = 'round';
  for (const road of graph.roads.values()) {
    const width = Math.max(1.2, (options.lineWidth ?? 3) * (road.zone === 'AUTOBAHN' ? 1.8 : road.zone === 'TEMPO30' ? 0.7 : 1));
    ctx.strokeStyle = road.zone === 'TEMPO30' ? '#39434f' : road.zone === 'LIVING_STREET' ? '#2f4a3e' : '#4b5563';
    ctx.lineWidth = width;
    ctx.beginPath();
    road.points.forEach((point, i) => {
      const p = project(point, view);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    if (road.tram) {
      ctx.strokeStyle = 'rgba(245,197,24,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  if (options.showControls !== false) {
    for (const junction of graph.junctions.values()) {
      if (junction.control === 'LINK') continue;
      const p = project(junction.pos, view);
      if (p.x < -20 || p.y < -20 || p.x > view.width + 20 || p.y > view.height + 20) continue;
      ctx.fillStyle = CONTROL_COLOURS[junction.control];
      ctx.beginPath();
      ctx.arc(p.x, p.y, junction.control === 'ROUNDABOUT' ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawFeatures(ctx: CanvasRenderingContext2D, graph: WorldGraph, view: MapView): void {
  for (const feature of graph.features) {
    const p = project(feature.pos, view);
    ctx.fillStyle =
      feature.kind === 'ZEBRA'
        ? '#f8f9fa'
        : feature.kind === 'BUS_STOP' || feature.kind === 'TRAM_STOP'
          ? '#74c0fc'
          : feature.kind === 'LEVEL_CROSSING'
            ? '#ff8787'
            : '#ced4da';
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
}

export function drawVehicles(
  ctx: CanvasRenderingContext2D,
  view: MapView,
  vehicles: { pos: Vec2; heading: number; kind?: string }[],
): void {
  for (const vehicle of vehicles) {
    const p = project(vehicle.pos, view);
    ctx.fillStyle = vehicle.kind === 'BIKE' ? '#ffd43b' : vehicle.kind === 'TRAM' ? '#f59f00' : '#adb5bd';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawEgo(ctx: CanvasRenderingContext2D, view: MapView, pos: Vec2, heading: number): void {
  const p = project(pos, view);
  const angle = heading + (view.rotate ?? 0);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  ctx.fillStyle = '#51cf66';
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-6, 5.5);
  ctx.lineTo(-6, -5.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawPath(ctx: CanvasRenderingContext2D, view: MapView, points: Vec2[], colour = '#51cf66'): void {
  if (points.length < 2) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  points.forEach((point, i) => {
    const p = project(point, view);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();
}
