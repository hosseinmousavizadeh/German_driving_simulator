import type { SignalState } from '../rules/types';
import type { Junction, SignalProgram, WorldGraph } from './types';

interface CycleSlot {
  approachIds: Set<string>;
  greenStart: number;
  greenEnd: number;
}

interface CompiledProgram {
  slots: CycleSlot[];
  cycle: number;
  program: SignalProgram;
  approaches: string[];
}

/**
 * German light sequence: Rot -> Rot/Gelb -> Grün -> Gelb -> Rot.
 * `TRAFFIC_LIGHT_OFF` junctions show a flashing amber, so the signs apply.
 */
export class SignalController {
  private compiled = new Map<string, CompiledProgram>();

  constructor(graph: WorldGraph) {
    for (const junction of graph.junctions.values()) {
      const program = junction.signalProgram;
      if (!program || junction.control === 'LINK') continue;
      const slots: CycleSlot[] = [];
      let t = 0;
      for (const phase of program.phases) {
        const greenStart = t + program.redAmber;
        const greenEnd = greenStart + phase.duration;
        slots.push({ approachIds: new Set(phase.green), greenStart, greenEnd });
        t = greenEnd + program.amber;
      }
      this.compiled.set(junction.id, {
        slots,
        cycle: Math.max(1, t),
        program,
        approaches: junction.approaches.map((a) => a.id),
      });
    }
  }

  stateFor(junction: Junction, approachId: string, time: number): SignalState {
    if (junction.control === 'TRAFFIC_LIGHT_OFF') return 'FLASHING_AMBER';
    if (junction.control !== 'TRAFFIC_LIGHT') return 'OFF';
    const compiled = this.compiled.get(junction.id);
    if (!compiled) return 'OFF';
    const { program } = compiled;
    const t = ((time + program.offset) % compiled.cycle + compiled.cycle) % compiled.cycle;
    for (const slot of compiled.slots) {
      if (!slot.approachIds.has(approachId)) continue;
      if (t >= slot.greenStart - program.redAmber && t < slot.greenStart) return 'RED_AMBER';
      if (t >= slot.greenStart && t < slot.greenEnd) return 'GREEN';
      if (t >= slot.greenEnd && t < slot.greenEnd + program.amber) return 'AMBER';
    }
    return 'RED';
  }

  /** Seconds until this approach turns green again (for the HUD countdown hint). */
  secondsToGreen(junction: Junction, approachId: string, time: number): number | null {
    const compiled = this.compiled.get(junction.id);
    if (!compiled || junction.control !== 'TRAFFIC_LIGHT') return null;
    const { program } = compiled;
    const t = ((time + program.offset) % compiled.cycle + compiled.cycle) % compiled.cycle;
    for (const slot of compiled.slots) {
      if (!slot.approachIds.has(approachId)) continue;
      const start = slot.greenStart;
      if (t < start) return start - t;
      if (t < slot.greenEnd) return 0;
      return compiled.cycle - t + start;
    }
    return null;
  }

  /** Pedestrian lights run opposite to the vehicle lights of the same approach. */
  pedestrianGreen(junction: Junction, approachId: string, time: number): boolean {
    const vehicle = this.stateFor(junction, approachId, time);
    return vehicle === 'RED';
  }
}
