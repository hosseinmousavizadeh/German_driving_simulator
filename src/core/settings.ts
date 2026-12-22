import { loadJson, saveJson } from './storage';

export type TrafficDensity = 'LOW' | 'MEDIUM' | 'HIGH';
export type Quality = 'LOW' | 'MEDIUM' | 'HIGH';
export type Weather = 'DRY' | 'RAIN' | 'NIGHT';

export interface Settings {
  density: TrafficDensity;
  quality: Quality;
  weather: Weather;
  /** Soft pause + explanation whenever a rule is broken. */
  trainingMode: boolean;
  /** Examiner instructions read out with speechSynthesis (de-DE). */
  voice: boolean;
  /** Show the driving-line / right-of-way debug helpers. */
  showHints: boolean;
  mirrors: boolean;
  /** Synthesised engine sound of the ego car (toggle with K). */
  engineSound: boolean;
  steeringSensitivity: number;
  imperfectDrivers: number;
  errorsToFail: number;
  seed: number;
}

export const DEFAULT_SETTINGS: Settings = {
  density: 'MEDIUM',
  quality: 'HIGH',
  weather: 'DRY',
  trainingMode: true,
  voice: true,
  showHints: true,
  mirrors: true,
  engineSound: true,
  steeringSensitivity: 1,
  imperfectDrivers: 0.12,
  errorsToFail: 3,
  seed: 20260101,
};

export class SettingsStore {
  private current: Settings;

  constructor() {
    this.current = loadJson<Settings>('settings', DEFAULT_SETTINGS);
  }

  get value(): Settings {
    return this.current;
  }

  patch(patch: Partial<Settings>): Settings {
    this.current = { ...this.current, ...patch };
    saveJson('settings', this.current);
    return this.current;
  }
}
