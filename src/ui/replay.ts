import type { Snapshot } from '../sim/simulation';
import type { Simulation } from '../sim/simulation';
import { drawEgo, drawMap, drawVehicles } from './map-draw';
import { formatTime } from './hud';

/** Plays back the ring buffer of simulation snapshots from above. */
export class ReplayViewer {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private frames: Snapshot[] = [];
  private index = 0;
  private playing = false;
  private scrubber: HTMLInputElement;
  private label: HTMLElement;
  private raf = 0;
  private zoom = 1.6;

  constructor(container: HTMLElement, private sim: Simulation, private onClose: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'overlay replay-overlay hidden';
    this.root.innerHTML = `
      <div class="panel wide">
        <h2>Wiederholung</h2>
        <canvas width="880" height="520"></canvas>
        <div class="replay-controls">
          <button data-ref="play">Pause</button>
          <input type="range" min="0" max="100" value="0" data-ref="scrub" />
          <span data-ref="label">00:00</span>
          <button data-ref="zoomin">+</button>
          <button data-ref="zoomout">−</button>
          <button class="primary" data-ref="close">Zurück</button>
        </div>
      </div>`;
    container.appendChild(this.root);
    this.canvas = this.root.querySelector('canvas') as HTMLCanvasElement;
    this.scrubber = this.root.querySelector('[data-ref="scrub"]') as HTMLInputElement;
    this.label = this.root.querySelector('[data-ref="label"]') as HTMLElement;
    this.root.querySelector('[data-ref="close"]')?.addEventListener('click', () => this.hide());
    this.root.querySelector('[data-ref="play"]')?.addEventListener('click', () => this.togglePlay());
    this.root.querySelector('[data-ref="zoomin"]')?.addEventListener('click', () => (this.zoom *= 1.3));
    this.root.querySelector('[data-ref="zoomout"]')?.addEventListener('click', () => (this.zoom /= 1.3));
    this.scrubber.addEventListener('input', () => {
      this.index = Math.round((Number(this.scrubber.value) / 100) * Math.max(0, this.frames.length - 1));
      this.drawFrame();
    });
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** Shows the given time range (seconds of simulation time). */
  show(from: number, to: number): void {
    this.frames = this.sim.history.range(from - 1, to + 1, (snapshot) => snapshot.time);
    if (this.frames.length === 0) this.frames = this.sim.history.toArray().slice(-120);
    this.index = 0;
    this.playing = true;
    this.root.classList.remove('hidden');
    this.loop();
  }

  hide(): void {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.root.classList.add('hidden');
    this.onClose();
  }

  private togglePlay(): void {
    this.playing = !this.playing;
    const button = this.root.querySelector('[data-ref="play"]');
    if (button) button.textContent = this.playing ? 'Pause' : 'Abspielen';
    if (this.playing) this.loop();
  }

  private loop(): void {
    cancelAnimationFrame(this.raf);
    const step = (): void => {
      if (!this.visible) return;
      if (this.playing) {
        this.index += 1;
        if (this.index >= this.frames.length) this.index = 0;
      }
      this.drawFrame();
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private drawFrame(): void {
    const ctx = this.canvas.getContext('2d');
    const frame = this.frames[this.index];
    if (!ctx || !frame) return;
    const view = {
      centre: frame.ego.pos,
      scale: this.zoom,
      width: this.canvas.width,
      height: this.canvas.height,
    };
    drawMap(ctx, this.sim.world.graph, view, { lineWidth: 10 });
    drawVehicles(ctx, view, frame.agents);
    drawVehicles(
      ctx,
      view,
      frame.pedestrians.map((p) => ({ pos: p.pos, heading: 0, kind: 'BIKE' })),
    );
    drawEgo(ctx, view, frame.ego.pos, frame.ego.heading);
    this.label.textContent = `${formatTime(frame.time)} · ${Math.round(Math.abs(frame.ego.speed) * 3.6)} km/h`;
    this.scrubber.value = String(Math.round((this.index / Math.max(1, this.frames.length - 1)) * 100));
  }
}
