import { loadJson, saveJson } from '../core/storage';

export interface DrillRecord {
  attempts: number;
  passes: number;
  bestSeconds: number | null;
  lastMessage: string;
}

export interface ExamRecord {
  date: string;
  passed: boolean;
  errors: number;
  serious: number;
  minutes: number;
  weakest: string;
}

interface ProgressData {
  drills: Record<string, DrillRecord>;
  exams: ExamRecord[];
}

const DEFAULT: ProgressData = { drills: {}, exams: [] };

export class Progress {
  private data: ProgressData;

  constructor() {
    this.data = loadJson<ProgressData>('progress', DEFAULT);
    if (!this.data.drills) this.data.drills = {};
    if (!this.data.exams) this.data.exams = [];
  }

  drill(id: string): DrillRecord {
    return this.data.drills[id] ?? { attempts: 0, passes: 0, bestSeconds: null, lastMessage: '' };
  }

  recordDrill(id: string, passed: boolean, seconds: number, message: string): void {
    const record = this.drill(id);
    const next: DrillRecord = {
      attempts: record.attempts + 1,
      passes: record.passes + (passed ? 1 : 0),
      bestSeconds: passed ? Math.min(record.bestSeconds ?? Infinity, Math.round(seconds)) : record.bestSeconds,
      lastMessage: message,
    };
    this.data.drills[id] = next;
    saveJson('progress', this.data);
  }

  recordExam(record: ExamRecord): void {
    this.data.exams = [record, ...this.data.exams].slice(0, 20);
    saveJson('progress', this.data);
  }

  get exams(): ExamRecord[] {
    return this.data.exams;
  }

  /** Drills the learner has not passed yet, as a suggestion list. */
  weakDrills(ids: string[]): string[] {
    return ids.filter((id) => this.drill(id).passes === 0);
  }
}
