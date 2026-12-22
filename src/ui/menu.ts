import type { Settings } from '../core/settings';
import { DRILLS } from '../scenarios/drills';
import type { Progress } from './progress';
import { KEY_HELP } from './overlays';

export type StartChoice = { kind: 'FREE' } | { kind: 'EXAM' } | { kind: 'DRILL'; id: string };

export interface MenuHooks {
  onStart(choice: StartChoice): void;
  onSettings(patch: Partial<Settings>): void;
}

const SELECTS: { key: keyof Settings; label: string; options: [string, string][] }[] = [
  {
    key: 'density',
    label: 'Verkehrsdichte',
    options: [
      ['LOW', 'wenig'],
      ['MEDIUM', 'mittel'],
      ['HIGH', 'viel'],
    ],
  },
  {
    key: 'weather',
    label: 'Situation',
    options: [
      ['DRY', 'Tag, trocken'],
      ['RAIN', 'Regen'],
      ['NIGHT', 'Dunkelheit'],
    ],
  },
  {
    key: 'quality',
    label: 'Grafik',
    options: [
      ['LOW', 'niedrig'],
      ['MEDIUM', 'mittel'],
      ['HIGH', 'hoch'],
    ],
  },
];

const TOGGLES: { key: keyof Settings; label: string; hint: string }[] = [
  { key: 'trainingMode', label: 'Trainingsmodus', hint: 'Bei jedem Fehler kurz anhalten und erklären' },
  { key: 'voice', label: 'Prüferstimme', hint: 'Anweisungen werden auf Deutsch vorgelesen' },
  { key: 'showHints', label: 'Vorfahrt-Hinweise', hint: 'Zeigt Vorfahrtregel und Beschilderung im HUD' },
  { key: 'mirrors', label: 'Spiegel rendern', hint: 'Innen- und Außenspiegel als echte Ansichten' },
];

export class Menu {
  readonly root: HTMLElement;

  constructor(
    container: HTMLElement,
    private settings: Settings,
    private progress: Progress,
    private hooks: MenuHooks,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'overlay menu-overlay';
    container.appendChild(this.root);
    this.render();
  }

  show(): void {
    this.render();
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  setSettings(settings: Settings): void {
    this.settings = settings;
  }

  private render(): void {
    const drills = DRILLS.map((drill) => {
      const record = this.progress.drill(drill.id);
      const status = record.passes > 0 ? 'passed' : record.attempts > 0 ? 'tried' : 'new';
      const badge = record.passes > 0 ? 'bestanden' : record.attempts > 0 ? 'offen' : 'neu';
      return `
        <button class="drill ${status}" data-drill="${drill.id}">
          <span class="drill-title">${drill.title}</span>
          <span class="drill-rule">${drill.rule}</span>
          <span class="drill-badge">${badge}</span>
        </button>`;
    }).join('');

    const exams = this.progress.exams
      .slice(0, 5)
      .map(
        (exam) =>
          `<li><strong class="${exam.passed ? 'ok' : 'bad'}">${exam.passed ? 'bestanden' : 'nicht bestanden'}</strong>
           · ${exam.date} · ${exam.errors} Fehler (${exam.serious} schwer) · ${exam.minutes} min
           ${exam.weakest ? `· schwächste Kategorie: ${exam.weakest}` : ''}</li>`,
      )
      .join('');

    this.root.innerHTML = `
      <div class="menu">
        <header>
          <h1>FahrSim <span>DE</span></h1>
          <p>Prüfungstrainer für die praktische Fahrerlaubnisprüfung Klasse B – Berlin-Neukölln,
             mit deutschen Verkehrsregeln (StVO), Fahraufgaben und elektronischem Prüfprotokoll.</p>
        </header>
        <div class="modes">
          <button class="mode" data-start="FREE">
            <h3>Freies Fahren</h3>
            <p>Stadt, Tempo-30-Kiez, Kreisverkehr, Landstraße und Autobahn ohne Zeitdruck erkunden.
               Fehler werden erklärt, aber nicht gewertet.</p>
          </button>
          <button class="mode primary" data-start="EXAM">
            <h3>Prüfungsfahrt</h3>
            <p>Geführte Prüfung mit Prüferanweisungen, zwei Grundfahraufgaben und Bewertung
               nach Fahraufgaben × Beobachtungskategorien.</p>
          </button>
          <button class="mode" data-start="DRILLS">
            <h3>Übungen</h3>
            <p>${DRILLS.length} kurze Situationen: rechts vor links, abknickende Vorfahrt, Grünpfeil,
               Kreisverkehr, Zebrastreifen, Bus, Bahnübergang, Autobahn.</p>
          </button>
        </div>

        <section class="drills" id="drill-section">
          <h2>Übungen</h2>
          <div class="drill-grid">${drills}</div>
        </section>

        <section class="settings">
          <h2>Einstellungen</h2>
          <div class="settings-grid">
            ${SELECTS.map(
              (select) => `
              <label>
                <span>${select.label}</span>
                <select data-setting="${select.key}">
                  ${select.options
                    .map(
                      ([value, label]) =>
                        `<option value="${value}" ${this.settings[select.key] === value ? 'selected' : ''}>${label}</option>`,
                    )
                    .join('')}
                </select>
              </label>`,
            ).join('')}
            <label>
              <span>Fehler pro Kategorie bis „nicht bestanden“</span>
              <input type="number" min="2" max="6" value="${this.settings.errorsToFail}" data-setting="errorsToFail" />
            </label>
            <label>
              <span>Zufallszahl (Welt &amp; Route)</span>
              <input type="number" value="${this.settings.seed}" data-setting="seed" />
            </label>
          </div>
          <div class="toggles">
            ${TOGGLES.map(
              (toggle) => `
              <label class="toggle">
                <input type="checkbox" data-setting="${toggle.key}" ${this.settings[toggle.key] ? 'checked' : ''} />
                <span><strong>${toggle.label}</strong><em>${toggle.hint}</em></span>
              </label>`,
            ).join('')}
          </div>
        </section>

        <section class="keys">
          <h2>Steuerung</h2>
          <div class="key-grid">${KEY_HELP.map((k) => `<kbd>${k.keys}</kbd><span>${k.action}</span>`).join('')}</div>
        </section>

        ${exams ? `<section class="history"><h2>Letzte Prüfungen</h2><ul>${exams}</ul></section>` : ''}

        <footer>
          <p>Die Regeln folgen der StVO in der vereinfachten Fassung aus <code>docs/RULES.md</code>.
             Sie ersetzen keine Fahrschule – aber sie trainieren genau die Punkte, auf die Prüfer achten.</p>
        </footer>
      </div>`;

    for (const button of [...this.root.querySelectorAll('[data-start]')] as HTMLElement[]) {
      button.addEventListener('click', () => {
        const kind = button.dataset.start;
        if (kind === 'FREE') this.hooks.onStart({ kind: 'FREE' });
        else if (kind === 'EXAM') this.hooks.onStart({ kind: 'EXAM' });
        else document.getElementById('drill-section')?.scrollIntoView({ behavior: 'smooth' });
      });
    }
    for (const button of [...this.root.querySelectorAll('[data-drill]')] as HTMLElement[]) {
      button.addEventListener('click', () => this.hooks.onStart({ kind: 'DRILL', id: button.dataset.drill ?? '' }));
    }
    for (const input of [...this.root.querySelectorAll('[data-setting]')] as (HTMLInputElement | HTMLSelectElement)[]) {
      input.addEventListener('change', () => {
        const key = input.dataset.setting as keyof Settings;
        if (input instanceof HTMLInputElement && input.type === 'checkbox') {
          this.hooks.onSettings({ [key]: input.checked } as Partial<Settings>);
        } else if (input instanceof HTMLInputElement && input.type === 'number') {
          this.hooks.onSettings({ [key]: Number(input.value) } as Partial<Settings>);
        } else {
          this.hooks.onSettings({ [key]: input.value } as unknown as Partial<Settings>);
        }
      });
    }
  }
}
