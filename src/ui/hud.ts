import type { EgoFrame, Violation } from '../rules/types';
import type { Simulation } from '../sim/simulation';
import { CONTROL_LABELS } from './map-draw';
import { WALKING_PACE_KMH, safeFollowingDistance } from '../rules/speed';

export interface HudState {
  mode: string;
  /** Examiner instruction or drill briefing. */
  subtitle: string;
  info?: string;
  timer?: string;
  taskName?: string;
  warning?: string;
  errors: number;
  seriousErrors: number;
}

const ZONE_LABELS: Record<string, string> = {
  INNERORTS: 'Innerorts',
  AUSSERORTS: 'Außerorts',
  TEMPO30: 'Tempo-30-Zone',
  LIVING_STREET: 'Verkehrsberuhigter Bereich',
  BICYCLE_ROAD: 'Fahrradstraße',
  AUTOBAHN: 'Autobahn',
};

const SIGNAL_LABELS: Record<string, string> = {
  RED: 'Rot',
  RED_AMBER: 'Rot-Gelb',
  AMBER: 'Gelb',
  GREEN: 'Grün',
  GREEN_ARROW: 'Grünpfeil-Signal',
  FLASHING_AMBER: 'Gelb blinkend',
  OFF: '',
};

const SIGN_LABELS: Record<string, string> = {
  PRIORITY: 'Vorfahrtstraße',
  PRIORITY_AT_JUNCTION: 'Vorfahrt',
  GIVE_WAY: 'Vorfahrt achten',
  STOP: 'Stop – anhalten!',
  NONE: '',
};

export class Hud {
  readonly root: HTMLElement;
  private speed!: HTMLElement;
  private speedArc!: SVGCircleElement;
  private limit!: HTMLElement;
  private zone!: HTMLElement;
  private gears!: HTMLElement[];
  private left!: HTMLElement;
  private right!: HTMLElement;
  private subtitle!: HTMLElement;
  private modeChip!: HTMLElement;
  private timer!: HTMLElement;
  private errorChip!: HTMLElement;
  private hint!: HTMLElement;
  private rules!: HTMLElement;
  private warningBar!: HTMLElement;
  private looks!: Record<string, HTMLElement>;
  private toasts!: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-top-left">
          <span class="chip chip-mode" data-ref="mode">Freies Fahren</span>
          <span class="chip" data-ref="timer">00:00</span>
          <span class="chip chip-errors" data-ref="errors">0 Fehler</span>
        </div>
        <div class="hud-top-right">
          <div class="looks">
            <span class="look" data-look="MIRROR_LEFT" title="Spiegel links (1)">◧</span>
            <span class="look" data-look="MIRROR_INTERIOR" title="Innenspiegel (2)">▭</span>
            <span class="look" data-look="MIRROR_RIGHT" title="Spiegel rechts (3)">◨</span>
            <span class="look" data-look="SHOULDER_LEFT" title="Schulterblick links (Q)">Q</span>
            <span class="look" data-look="SHOULDER_RIGHT" title="Schulterblick rechts (E)">E</span>
          </div>
        </div>
      </div>
      <div class="hud-subtitle" data-ref="subtitle"></div>
      <div class="hud-warning" data-ref="warning"></div>
      <div class="hud-rules" data-ref="rules"></div>
      <div class="hud-toasts" data-ref="toasts"></div>
      <div class="hud-bottom">
        <div class="cluster">
          <svg class="speedo" viewBox="0 0 120 120">
            <circle class="speedo-track" cx="60" cy="60" r="50"></circle>
            <circle class="speedo-arc" data-ref="arc" cx="60" cy="60" r="50"></circle>
          </svg>
          <div class="speedo-value"><strong data-ref="speed">0</strong><span>km/h</span></div>
        </div>
        <div class="controls-column">
          <div class="gears">
            <span data-gear="P">P</span><span data-gear="R">R</span><span data-gear="N">N</span><span data-gear="D">D</span>
          </div>
          <div class="blinkers">
            <span class="blinker left" data-ref="left">◀</span>
            <span class="blinker right" data-ref="right">▶</span>
          </div>
        </div>
        <div class="limit-box">
          <div class="limit-sign" data-ref="limit">50</div>
          <div class="zone" data-ref="zone">Innerorts</div>
        </div>
        <div class="hud-hint" data-ref="hint"></div>
      </div>
    `;
    container.appendChild(this.root);
    const ref = (name: string): HTMLElement => this.root.querySelector(`[data-ref="${name}"]`) as HTMLElement;
    this.speed = ref('speed');
    this.speedArc = this.root.querySelector('[data-ref="arc"]') as unknown as SVGCircleElement;
    this.limit = ref('limit');
    this.zone = ref('zone');
    this.left = ref('left');
    this.right = ref('right');
    this.subtitle = ref('subtitle');
    this.modeChip = ref('mode');
    this.timer = ref('timer');
    this.errorChip = ref('errors');
    this.hint = ref('hint');
    this.rules = ref('rules');
    this.warningBar = ref('warning');
    this.toasts = ref('toasts');
    this.gears = [...this.root.querySelectorAll('[data-gear]')] as HTMLElement[];
    this.looks = {};
    for (const element of [...this.root.querySelectorAll('[data-look]')] as HTMLElement[]) {
      this.looks[element.dataset.look ?? ''] = element;
    }
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  /** Called every rendered frame. */
  update(sim: Simulation, state: HudState): void {
    const frame = sim.frame;
    const car = sim.car.state;
    const speedKmh = Math.round(frame.speedKmh);
    this.speed.textContent = String(speedKmh);
    const fraction = Math.min(1, frame.speedKmh / 160);
    const circumference = 2 * Math.PI * 50;
    this.speedArc.style.strokeDasharray = `${circumference * fraction * 0.75} ${circumference}`;
    const over = frame.speedKmh - frame.speedLimit;
    this.speed.parentElement?.classList.toggle('over-limit', over > 5);
    this.speed.parentElement?.classList.toggle('slightly-over', over > 1 && over <= 5);

    const limitText =
      frame.zone === 'AUTOBAHN' && frame.speedLimit >= 130
        ? '130'
        : frame.zone === 'LIVING_STREET'
          ? String(WALKING_PACE_KMH)
          : String(frame.speedLimit);
    this.limit.textContent = limitText;
    this.limit.classList.toggle('advisory', frame.zone === 'AUTOBAHN' && frame.speedLimit >= 130);
    this.zone.textContent = ZONE_LABELS[frame.zone] ?? frame.zone;

    for (const element of this.gears) {
      element.classList.toggle('active', element.dataset.gear === car.gear);
    }
    const blink = Math.floor(sim.time * 1.6) % 2 === 0;
    this.left.classList.toggle('on', blink && (car.indicator === 'LEFT' || car.indicator === 'HAZARD'));
    this.right.classList.toggle('on', blink && (car.indicator === 'RIGHT' || car.indicator === 'HAZARD'));

    this.modeChip.textContent = state.mode;
    this.timer.textContent = state.timer ?? formatTime(sim.time);
    this.errorChip.textContent =
      state.seriousErrors > 0
        ? `${state.errors} Fehler · ${state.seriousErrors} schwer`
        : `${state.errors} Fehler`;
    this.errorChip.classList.toggle('bad', state.seriousErrors > 0);

    this.subtitle.textContent = state.subtitle;
    this.subtitle.classList.toggle('visible', state.subtitle.length > 0);

    const warning = state.warning ?? this.liveWarning(sim, frame);
    this.warningBar.textContent = warning ?? '';
    this.warningBar.classList.toggle('visible', !!warning);

    this.rules.innerHTML = this.ruleBadges(sim, frame);
    this.hint.textContent = state.info ?? '';

    // Read the tracker directly so the lamps react in the same frame as the key press.
    const now = sim.time;
    const stamps = sim.observation.timestamps();
    const recent: Record<string, number> = {
      MIRROR_LEFT: stamps.mirrorLeft,
      MIRROR_INTERIOR: stamps.mirrorInterior,
      MIRROR_RIGHT: stamps.mirrorRight,
      SHOULDER_LEFT: stamps.shoulderLeft,
      SHOULDER_RIGHT: stamps.shoulderRight,
    };
    for (const [key, element] of Object.entries(this.looks)) {
      element.classList.toggle('fresh', now - (recent[key] ?? -99) < 3);
    }
  }

  private liveWarning(sim: Simulation, frame: EgoFrame): string | undefined {
    if (frame.wrongWay) return 'FALSCHE RICHTUNG – sofort anhalten!';
    if (sim.car.state.handbrake && frame.speed < 0.3 && sim.car.state.gear === 'P') return undefined;
    if (frame.junction && frame.junction.conflicts.length > 0 && frame.junction.distance < 28 && frame.junction.distance > -4) {
      return 'Vorfahrt gewähren!';
    }
    if (frame.junction && (frame.junction.occupied ?? 0) > 0 && frame.junction.distance < 22 && frame.junction.distance > -6) {
      return 'Kreuzung noch belegt – warten, bis sie frei ist.';
    }
    if (frame.zebraAhead && (frame.zebraAhead.pedestrianOn || frame.zebraAhead.pedestrianWaiting) && frame.zebraAhead.distance > -2 && frame.zebraAhead.distance < 30) {
      return frame.zebraAhead.kind === 'TRAM'
        ? 'Fahrgäste queren die Fahrbahn – anhalten!'
        : 'Fußgänger am Überweg – anhalten!';
    }
    if (frame.hazardAhead && frame.hazardAhead.distance < 30) {
      return frame.hazardAhead.child ? 'Kind auf der Fahrbahn – bremsen!' : 'Fußgänger auf der Fahrbahn – bremsen!';
    }
    if (frame.stopAhead?.kind === 'BUS_HAZARD' && frame.stopAhead.distance < 30 && frame.stopAhead.distance > -8) {
      return 'Bus mit Warnblinklicht – Schrittgeschwindigkeit!';
    }
    if (frame.levelCrossing?.closed && frame.levelCrossing.distance > 0 && frame.levelCrossing.distance < 90) {
      return 'Bahnübergang geschlossen – anhalten!';
    }
    if (frame.emergency && !frame.emergency.madeWay) return 'Einsatzfahrzeug – Platz machen!';
    const leader = sim.traffic.leaderForEgo(frame.pos, frame.heading);
    if (leader && frame.speedKmh > 25 && leader.distance < safeFollowingDistance(frame.speedKmh) * 0.6) {
      return 'Abstand zu gering (halber Tacho)!';
    }
    return undefined;
  }

  private ruleBadges(sim: Simulation, frame: EgoFrame): string {
    if (!sim.settingsValue.showHints) return '';
    const badges: string[] = [];
    const junction = frame.junction;
    if (junction && junction.distance < 85) {
      badges.push(`<span class="badge control">${CONTROL_LABELS[junction.control]}</span>`);
      const sign = SIGN_LABELS[junction.sign];
      if (sign) badges.push(`<span class="badge sign">${sign}</span>`);
      const signal = SIGNAL_LABELS[junction.signal];
      if (signal) badges.push(`<span class="badge signal ${junction.signal.toLowerCase()}">${signal}</span>`);
      if (junction.greenArrowSign) badges.push('<span class="badge arrow">Grünpfeil: erst halten!</span>');
      if (junction.manoeuvre !== 'STRAIGHT') {
        badges.push(
          `<span class="badge turn">${junction.manoeuvre === 'LEFT' ? 'Linksabbiegen' : 'Rechtsabbiegen'}</span>`,
        );
      }
      if (junction.conflicts.length > 0) {
        badges.push(`<span class="badge yield">Warten: ${junction.conflicts.length} Fahrzeug(e) haben Vorfahrt</span>`);
      } else if (junction.distance < 40) {
        badges.push('<span class="badge free">Frei</span>');
      }
    }
    if (frame.cyclistBeside && frame.cyclistBeside.lateralGap < 2) {
      badges.push(`<span class="badge yield">Radfahrer: ${frame.cyclistBeside.lateralGap.toFixed(1)} m Abstand</span>`);
    }
    return badges.join('');
  }

  /** Shows a violation card for a few seconds. */
  toast(violation: Violation): void {
    const card = document.createElement('div');
    card.className = `toast ${violation.severity.toLowerCase()}`;
    card.innerHTML = `
      <div class="toast-head">${severityLabel(violation.severity)}</div>
      <div class="toast-body">${violation.message}</div>
      <div class="toast-rule">${violation.rule}</div>
    `;
    this.toasts.appendChild(card);
    setTimeout(() => card.classList.add('fade'), 4200);
    setTimeout(() => card.remove(), 5200);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
  }
}

export function severityLabel(severity: string): string {
  switch (severity) {
    case 'SERIOUS':
      return 'Schwerer Fehler';
    case 'ERROR':
      return 'Fehler';
    case 'MINOR':
      return 'Hinweis';
    default:
      return 'Gut gemacht';
  }
}

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
