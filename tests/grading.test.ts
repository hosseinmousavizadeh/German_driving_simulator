import { describe, expect, it } from 'vitest';
import { grade, liveVerdict } from '../src/exam/grading';
import type { Violation } from '../src/rules/types';

const violation = (patch: Partial<Violation>): Violation => ({
  id: 'v',
  code: 'SPEEDING',
  severity: 'ERROR',
  category: 'GESCHWINDIGKEITSANPASSUNG',
  task: 'ALLGEMEIN',
  time: 10,
  message: 'Zu schnell.',
  rule: '§ 3 StVO',
  ...patch,
});

const base = {
  goodMarks: [],
  durationSeconds: 600,
  distanceMetres: 5000,
  errorsToFail: 3,
  tasksCompleted: [],
  manoeuvres: [],
};

describe('exam grading', () => {
  it('passes a clean drive', () => {
    const protocol = grade({ ...base, violations: [violation({ severity: 'MINOR' })] });
    expect(protocol.passed).toBe(true);
    expect(protocol.counts.MINOR).toBe(1);
  });

  it('fails immediately on a serious error', () => {
    const protocol = grade({
      ...base,
      violations: [violation({ severity: 'SERIOUS', code: 'RED_LIGHT', message: 'Bei Rot gefahren.' })],
    });
    expect(protocol.passed).toBe(false);
    expect(protocol.failReasons[0]).toContain('Bei Rot gefahren');
  });

  it('fails after repeated errors in the same category', () => {
    const protocol = grade({ ...base, violations: [violation({}), violation({}), violation({})] });
    expect(protocol.passed).toBe(false);
    expect(protocol.failReasons.join(' ')).toContain('Geschwindigkeitsanpassung');
  });

  it('keeps errors in different categories under the threshold', () => {
    const protocol = grade({
      ...base,
      violations: [
        violation({}),
        violation({ category: 'KOMMUNIKATION' }),
        violation({ category: 'VERKEHRSBEOBACHTUNG' }),
      ],
    });
    expect(protocol.passed).toBe(true);
  });

  it('fails when a Grundfahraufgabe was not passed', () => {
    const protocol = grade({
      ...base,
      violations: [],
      manoeuvres: [{ name: 'Rückwärts einparken', passed: false, attempts: 2, note: 'Bordstein berührt' }],
    });
    expect(protocol.passed).toBe(false);
  });

  it('builds the task x category grid', () => {
    const protocol = grade({
      ...base,
      violations: [violation({ task: 'KREUZUNG', category: 'VERKEHRSBEOBACHTUNG', severity: 'SERIOUS' })],
      goodMarks: [violation({ task: 'KREUZUNG', category: 'KOMMUNIKATION', severity: 'GOOD' })],
    });
    expect(protocol.grid.get('KREUZUNG')?.get('VERKEHRSBEOBACHTUNG')?.serious).toBe(1);
    expect(protocol.grid.get('KREUZUNG')?.get('KOMMUNIKATION')?.good).toBe(1);
  });

  it('warns live as soon as the drive is lost', () => {
    expect(liveVerdict([violation({ severity: 'MINOR' })], 3).failed).toBe(false);
    expect(liveVerdict([violation({ severity: 'SERIOUS' })], 3).failed).toBe(true);
    expect(liveVerdict([violation({}), violation({})], 2).failed).toBe(true);
  });
});
