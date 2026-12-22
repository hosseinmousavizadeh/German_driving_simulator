/** Fixed-step simulation loop, decoupled from rendering. */

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export interface LoopHooks {
  /** Called at a fixed 60 Hz with dt = SIM_DT. */
  update(dt: number, simTime: number): void;
  /** Called once per animation frame with the interpolation alpha. */
  render(alpha: number, frameDt: number): void;
}

export class GameLoop {
  private rafId = 0;
  private lastWallTime = 0;
  private accumulator = 0;
  private simTime = 0;
  private running = false;
  private paused = false;
  private readonly maxStepsPerFrame = 6;

  constructor(private hooks: LoopHooks) {}

  get time(): number {
    return this.simTime;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastWallTime = performance.now();
    const frame = (now: number): void => {
      if (!this.running) return;
      const frameDt = Math.min(0.25, (now - this.lastWallTime) / 1000);
      this.lastWallTime = now;
      if (!this.paused) {
        this.accumulator += frameDt;
        let steps = 0;
        while (this.accumulator >= SIM_DT && steps < this.maxStepsPerFrame) {
          this.hooks.update(SIM_DT, this.simTime);
          this.simTime += SIM_DT;
          this.accumulator -= SIM_DT;
          steps += 1;
        }
        if (steps === this.maxStepsPerFrame) this.accumulator = 0;
      }
      this.hooks.render(this.accumulator / SIM_DT, frameDt);
      this.rafId = requestAnimationFrame(frame);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /** Advance the simulation by one fixed step while paused (debug stepping). */
  step(): void {
    this.hooks.update(SIM_DT, this.simTime);
    this.simTime += SIM_DT;
  }
}
