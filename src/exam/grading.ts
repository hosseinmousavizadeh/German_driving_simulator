import type { DrivingTask, ObservationCategory, Severity, Violation } from '../rules/types';

export const CATEGORY_LABELS: Record<ObservationCategory, string> = {
  VERKEHRSBEOBACHTUNG: 'Verkehrsbeobachtung',
  FAHRZEUGPOSITIONIERUNG: 'Fahrzeugpositionierung',
  GESCHWINDIGKEITSANPASSUNG: 'Geschwindigkeitsanpassung',
  KOMMUNIKATION: 'Kommunikation',
  FAHRZEUGBEDIENUNG: 'Fahrzeugbedienung / Umwelt',
};

export const TASK_LABELS: Record<DrivingTask, string> = {
  KREUZUNG: 'Kreuzungen',
  EINMUENDUNG: 'Einmündungen',
  KREISVERKEHR: 'Kreisverkehr',
  SPURWECHSEL: 'Fahrstreifenwechsel',
  VORBEIFAHREN: 'Vorbeifahren',
  UEBERHOLEN: 'Überholen',
  EINFAEDELN: 'Einfädeln',
  AUSFAEDELN: 'Ausfädeln',
  KURVE: 'Kurven',
  FUSSGAENGERUEBERWEG: 'Fußgängerüberweg',
  HALTESTELLE: 'Haltestellen',
  BAHNUEBERGANG: 'Bahnübergang',
  ANFAHREN: 'Anfahren',
  ANHALTEN: 'Anhalten',
  PARKEN: 'Parken',
  UMKEHREN: 'Umkehren',
  GEFAHRENBREMSUNG: 'Gefahrenbremsung',
  ALLGEMEIN: 'Allgemeines Fahrverhalten',
};

export interface GridCell {
  minor: number;
  error: number;
  serious: number;
  good: number;
}

export interface Protocol {
  passed: boolean;
  /** Reasons for failing, in German. */
  failReasons: string[];
  grid: Map<DrivingTask, Map<ObservationCategory, GridCell>>;
  entries: Violation[];
  goodEntries: Violation[];
  counts: Record<Severity, number>;
  categoryErrors: Record<ObservationCategory, number>;
  durationSeconds: number;
  distanceMetres: number;
  tasksCompleted: DrivingTask[];
  manoeuvres: { name: string; passed: boolean; attempts: number; note: string }[];
}

export interface GradingInput {
  violations: Violation[];
  goodMarks: Violation[];
  durationSeconds: number;
  distanceMetres: number;
  errorsToFail: number;
  tasksCompleted: DrivingTask[];
  manoeuvres: { name: string; passed: boolean; attempts: number; note: string }[];
}

const emptyCell = (): GridCell => ({ minor: 0, error: 0, serious: 0, good: 0 });

/** Builds the task × category grid of the German e-Prüfprotokoll and the verdict. */
export function grade(input: GradingInput): Protocol {
  const grid = new Map<DrivingTask, Map<ObservationCategory, GridCell>>();
  const counts: Record<Severity, number> = { GOOD: 0, MINOR: 0, ERROR: 0, SERIOUS: 0 };
  const categoryErrors: Record<ObservationCategory, number> = {
    VERKEHRSBEOBACHTUNG: 0,
    FAHRZEUGPOSITIONIERUNG: 0,
    GESCHWINDIGKEITSANPASSUNG: 0,
    KOMMUNIKATION: 0,
    FAHRZEUGBEDIENUNG: 0,
  };

  const cellFor = (task: DrivingTask, category: ObservationCategory): GridCell => {
    let row = grid.get(task);
    if (!row) {
      row = new Map();
      grid.set(task, row);
    }
    let cell = row.get(category);
    if (!cell) {
      cell = emptyCell();
      row.set(category, cell);
    }
    return cell;
  };

  for (const violation of input.violations) {
    const cell = cellFor(violation.task, violation.category);
    counts[violation.severity] += 1;
    if (violation.severity === 'SERIOUS') cell.serious += 1;
    else if (violation.severity === 'ERROR') {
      cell.error += 1;
      categoryErrors[violation.category] += 1;
    } else if (violation.severity === 'MINOR') cell.minor += 1;
  }
  for (const good of input.goodMarks) {
    cellFor(good.task, good.category).good += 1;
    counts.GOOD += 1;
  }

  const failReasons: string[] = [];
  const serious = input.violations.filter((v) => v.severity === 'SERIOUS');
  for (const violation of serious.slice(0, 6)) {
    failReasons.push(`Schwerer Fehler: ${violation.message} (${violation.rule})`);
  }
  for (const [category, errors] of Object.entries(categoryErrors) as [ObservationCategory, number][]) {
    if (errors >= input.errorsToFail) {
      failReasons.push(
        `${errors} Fehler in der Kategorie ${CATEGORY_LABELS[category]} (ab ${input.errorsToFail} gilt die Prüfung als nicht bestanden).`,
      );
    }
  }
  for (const manoeuvre of input.manoeuvres) {
    if (!manoeuvre.passed) failReasons.push(`Grundfahraufgabe nicht bestanden: ${manoeuvre.name}.`);
  }

  return {
    passed: failReasons.length === 0,
    failReasons,
    grid,
    entries: input.violations.filter((v) => v.severity !== 'GOOD'),
    goodEntries: input.goodMarks,
    counts,
    categoryErrors,
    durationSeconds: input.durationSeconds,
    distanceMetres: input.distanceMetres,
    tasksCompleted: input.tasksCompleted,
    manoeuvres: input.manoeuvres,
  };
}

/** Would the drive be failed right now? Used for the live "Prüfung gefährdet" warning. */
export function liveVerdict(
  violations: Violation[],
  errorsToFail: number,
): { failed: boolean; reason?: string } {
  const serious = violations.find((v) => v.severity === 'SERIOUS');
  if (serious) return { failed: true, reason: serious.message };
  const perCategory = new Map<ObservationCategory, number>();
  for (const violation of violations) {
    if (violation.severity !== 'ERROR') continue;
    const next = (perCategory.get(violation.category) ?? 0) + 1;
    perCategory.set(violation.category, next);
    if (next >= errorsToFail) {
      return { failed: true, reason: `${errorsToFail} Fehler in ${CATEGORY_LABELS[violation.category]}` };
    }
  }
  return { failed: false };
}
