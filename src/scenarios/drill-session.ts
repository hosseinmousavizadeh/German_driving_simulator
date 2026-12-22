import { dist } from '../core/math';
import type { Simulation } from '../sim/simulation';
import type { Drill } from './drill-helpers';

/** Runs one drill and decides pass/fail from the watched violations. */
export class DrillSession {
  state: 'BRIEFING' | 'RUNNING' | 'PASSED' | 'FAILED' = 'BRIEFING';
  message = '';
  elapsed = 0;
  private startViolations = 0;

  constructor(private sim: Simulation, readonly drill: Drill) {}

  start(): void {
    this.sim.violations = [];
    this.sim.goodMarks = [];
    this.sim.traffic.spawning = false;
    this.sim.pedestrians.spawning = false;
    this.drill.setup(this.sim);
    this.sim.detector.reset();
    this.startViolations = 0;
    this.state = 'RUNNING';
    this.elapsed = 0;
    this.message = '';
  }

  update(dt: number): void {
    if (this.state !== 'RUNNING') return;
    this.elapsed += dt;
    const fresh = this.sim.violations.slice(this.startViolations);
    const bad = fresh.find((v) => this.drill.watch.includes(v.code));
    if (bad) {
      this.state = 'FAILED';
      this.message = `${bad.message} (${bad.rule})`;
      return;
    }
    const outcome = this.drill.check(this.sim, this.elapsed);
    if (outcome) {
      this.state = outcome.passed ? 'PASSED' : 'FAILED';
      this.message = outcome.message;
      return;
    }
    if (this.elapsed > this.drill.seconds) {
      this.state = 'FAILED';
      this.message = 'Zeit abgelaufen. Versuchen Sie es noch einmal.';
    }
  }

  /** Distance to the nearest drill target, used for the hint bar. */
  get hint(): string {
    return this.drill.hint ?? '';
  }

  distanceDriven(): number {
    return this.sim.car.state.odometer;
  }

  nearestAgentDistance(): number {
    let best = Infinity;
    for (const agent of this.sim.traffic.agents) best = Math.min(best, dist(agent.pos, this.sim.car.state.pos));
    return best;
  }
}
