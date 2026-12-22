import { CATEGORY_LABELS, TASK_LABELS, type Protocol } from '../exam/grading';
import type { DrivingTask, ObservationCategory, Violation } from '../rules/types';
import { formatTime, severityLabel } from './hud';

const CATEGORIES: ObservationCategory[] = [
  'VERKEHRSBEOBACHTUNG',
  'FAHRZEUGPOSITIONIERUNG',
  'GESCHWINDIGKEITSANPASSUNG',
  'KOMMUNIKATION',
  'FAHRZEUGBEDIENUNG',
];

export interface ReportHooks {
  onReplay(violation: Violation): void;
  onRestart(): void;
  onMenu(): void;
}

/** The e-Prüfprotokoll screen: verdict, grid, every error with its rule. */
export class ReportScreen {
  readonly root: HTMLElement;

  constructor(container: HTMLElement, private hooks: ReportHooks) {
    this.root = document.createElement('div');
    this.root.className = 'overlay report-overlay hidden';
    container.appendChild(this.root);
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(protocol: Protocol, title = 'Prüfungsprotokoll'): void {
    const tasks = [...protocol.grid.keys()].sort((a, b) => TASK_LABELS[a].localeCompare(TASK_LABELS[b]));
    const rows = tasks
      .map((task: DrivingTask) => {
        const cells = CATEGORIES.map((category) => {
          const cell = protocol.grid.get(task)?.get(category);
          if (!cell) return '<td></td>';
          const parts: string[] = [];
          if (cell.serious) parts.push(`<b class="serious">${cell.serious}</b>`);
          if (cell.error) parts.push(`<b class="error">${cell.error}</b>`);
          if (cell.minor) parts.push(`<b class="minor">${cell.minor}</b>`);
          if (cell.good) parts.push(`<b class="good">${cell.good}</b>`);
          return `<td>${parts.join(' ') || ''}</td>`;
        }).join('');
        return `<tr><th>${TASK_LABELS[task]}</th>${cells}</tr>`;
      })
      .join('');

    const entries = protocol.entries
      .map(
        (violation, index) => `
        <li class="${violation.severity.toLowerCase()}">
          <div class="entry-head">
            <span class="sev">${severityLabel(violation.severity)}</span>
            <span class="time">${formatTime(violation.time)}</span>
            <span class="task">${TASK_LABELS[violation.task]}</span>
          </div>
          <div class="entry-body">${violation.message}</div>
          <div class="entry-foot">
            <span class="rule">${violation.rule}</span>
            <button data-replay="${index}">Wiederholung ansehen</button>
          </div>
        </li>`,
      )
      .join('');

    const manoeuvres = protocol.manoeuvres
      .map(
        (manoeuvre) =>
          `<li class="${manoeuvre.passed ? 'ok' : 'bad'}">
             <strong>${manoeuvre.name}</strong> – ${manoeuvre.passed ? 'bestanden' : 'nicht bestanden'}
             (${manoeuvre.attempts}. Versuch) <em>${manoeuvre.note}</em>
           </li>`,
      )
      .join('');

    const tasksDone = protocol.tasksCompleted.map((task) => `<span class="pill">${TASK_LABELS[task]}</span>`).join('');

    this.root.innerHTML = `
      <div class="panel report">
        <div class="verdict ${protocol.passed ? 'passed' : 'failed'}">
          <h2>${protocol.passed ? 'Bestanden' : 'Nicht bestanden'}</h2>
          <p>${title}</p>
        </div>
        <div class="stats">
          <div><span>${formatTime(protocol.durationSeconds)}</span><em>Fahrzeit</em></div>
          <div><span>${(protocol.distanceMetres / 1000).toFixed(1)} km</span><em>Strecke</em></div>
          <div><span>${protocol.counts.SERIOUS}</span><em>schwere Fehler</em></div>
          <div><span>${protocol.counts.ERROR}</span><em>Fehler</em></div>
          <div><span>${protocol.counts.MINOR}</span><em>Hinweise</em></div>
          <div><span>${protocol.counts.GOOD}</span><em>positiv</em></div>
        </div>
        ${
          protocol.failReasons.length
            ? `<div class="fail-reasons"><h3>Gründe</h3><ul>${protocol.failReasons
                .map((reason) => `<li>${reason}</li>`)
                .join('')}</ul></div>`
            : '<p class="muted">Keine schweren Fehler, keine Häufung von Fehlern in einer Kategorie.</p>'
        }
        ${manoeuvres ? `<div class="manoeuvres"><h3>Grundfahraufgaben</h3><ul>${manoeuvres}</ul></div>` : ''}
        <h3>Bewertungsraster (Fahraufgaben × Beobachtungskategorien)</h3>
        <div class="grid-wrap">
          <table class="grid">
            <thead><tr><th></th>${CATEGORIES.map((c) => `<th>${CATEGORY_LABELS[c]}</th>`).join('')}</tr></thead>
            <tbody>${rows || '<tr><td colspan="6" class="muted">Keine Einträge</td></tr>'}</tbody>
          </table>
        </div>
        ${tasksDone ? `<h3>Gefahrene Fahraufgaben</h3><div class="pills">${tasksDone}</div>` : ''}
        ${entries ? `<h3>Einzelne Fehler</h3><ul class="entries">${entries}</ul>` : ''}
        <div class="row">
          <button data-ref="print">Protokoll drucken</button>
          <button data-ref="restart">Nochmal fahren</button>
          <button class="primary" data-ref="menu">Zum Menü</button>
        </div>
      </div>`;

    this.root.classList.remove('hidden');
    this.root.querySelector('[data-ref="print"]')?.addEventListener('click', () => window.print());
    this.root.querySelector('[data-ref="restart"]')?.addEventListener('click', () => {
      this.hide();
      this.hooks.onRestart();
    });
    this.root.querySelector('[data-ref="menu"]')?.addEventListener('click', () => {
      this.hide();
      this.hooks.onMenu();
    });
    for (const button of [...this.root.querySelectorAll('[data-replay]')] as HTMLElement[]) {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.replay);
        const violation = protocol.entries[index];
        if (violation) this.hooks.onReplay(violation);
      });
    }
  }
}
