import type { Simulation } from '../sim/simulation';
import type { Violation } from '../rules/types';
import { CONTROL_COLOURS, CONTROL_LABELS, drawEgo, drawFeatures, drawMap, drawPath, drawVehicles } from './map-draw';
import { severityLabel } from './hud';

export const KEY_HELP: { keys: string; action: string }[] = [
  { keys: 'W / ↑', action: 'Gas' },
  { keys: 'S / ↓', action: 'Bremse' },
  { keys: 'A / D oder ← / →', action: 'Lenken' },
  { keys: 'Leertaste', action: 'Handbremse' },
  { keys: ', / .', action: 'Blinker links / rechts' },
  { keys: 'H', action: 'Warnblinker' },
  { keys: 'G', action: 'Gang D ↔ R (im Stand)' },
  { keys: 'N / X', action: 'Neutral / Parken' },
  { keys: 'Q / E', action: 'Schulterblick links / rechts' },
  { keys: '1 / 2 / 3', action: 'Spiegel links / innen / rechts' },
  { keys: 'C', action: 'Kamera wechseln (Cockpit / Verfolger / Vogelperspektive)' },
  { keys: 'M', action: 'Karte' },
  { keys: 'K', action: 'Motorgeräusch an / aus' },
  { keys: 'T', action: 'Wiederholung der letzten Situation' },
  { keys: 'P', action: 'Pause' },
  { keys: 'F1', action: 'Hilfe' },
  { keys: 'F3', action: 'Debug-Info' },
  { keys: 'Rücktaste', action: 'Übung / Fahrt neu starten' },
  { keys: 'Esc', action: 'Menü' },
];

export class HelpOverlay {
  readonly root: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'overlay help-overlay hidden';
    this.root.innerHTML = `
      <div class="panel">
        <h2>Steuerung</h2>
        <div class="key-grid">
          ${KEY_HELP.map((k) => `<kbd>${k.keys}</kbd><span>${k.action}</span>`).join('')}
        </div>
        <p class="muted">
          Gamepads und Lenkräder werden automatisch erkannt (Achse 1 = Lenken, Trigger = Gas/Bremse).
        </p>
        <button class="primary" data-close>Weiterfahren</button>
      </div>`;
    container.appendChild(this.root);
    this.root.querySelector('[data-close]')?.addEventListener('click', () => this.hide());
  }

  toggle(): void {
    this.root.classList.toggle('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }
}

export class MapOverlay {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;

  constructor(container: HTMLElement, private sim: Simulation) {
    this.root = document.createElement('div');
    this.root.className = 'overlay map-overlay hidden';
    this.root.innerHTML = `
      <div class="panel wide">
        <h2>Karte · Berlin-Neukölln</h2>
        <canvas width="900" height="620"></canvas>
        <div class="legend">
          ${Object.entries(CONTROL_LABELS)
            .filter(([key]) => key !== 'LINK')
            .map(
              ([key, label]) =>
                `<span><i style="background:${CONTROL_COLOURS[key as keyof typeof CONTROL_COLOURS]}"></i>${label}</span>`,
            )
            .join('')}
        </div>
        <button class="primary" data-close>Schließen (M)</button>
      </div>`;
    container.appendChild(this.root);
    this.canvas = this.root.querySelector('canvas') as HTMLCanvasElement;
    this.root.querySelector('[data-close]')?.addEventListener('click', () => this.hide());
  }

  toggle(): void {
    this.root.classList.toggle('hidden');
    if (!this.root.classList.contains('hidden')) this.draw();
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  draw(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const graph = this.sim.world.graph;
    const bounds = graph.bounds;
    const scale = Math.min(
      this.canvas.width / (bounds.maxX - bounds.minX + 160),
      this.canvas.height / (bounds.maxZ - bounds.minZ + 160),
    );
    const view = {
      centre: { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 },
      scale,
      width: this.canvas.width,
      height: this.canvas.height,
    };
    drawMap(ctx, graph, view, { lineWidth: 3 });
    drawFeatures(ctx, graph, view);
    drawVehicles(ctx, view, this.sim.traffic.agents);
    drawEgo(ctx, view, this.sim.car.state.pos, this.sim.car.state.heading);
  }
}

/** Minimap in the corner, always following the car. */
export class Minimap {
  readonly canvas: HTMLCanvasElement;

  constructor(container: HTMLElement, private sim: Simulation) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    this.canvas.width = 230;
    this.canvas.height = 230;
    container.appendChild(this.canvas);
  }

  setVisible(visible: boolean): void {
    this.canvas.style.display = visible ? '' : 'none';
  }

  draw(routePoints?: { x: number; z: number }[]): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const view = {
      centre: this.sim.car.state.pos,
      scale: 0.55,
      width: this.canvas.width,
      height: this.canvas.height,
      rotate: -this.sim.car.state.heading - Math.PI / 2,
    };
    drawMap(ctx, this.sim.world.graph, view, { lineWidth: 6 });
    if (routePoints && routePoints.length > 1) drawPath(ctx, view, routePoints, 'rgba(81,207,102,0.55)');
    drawVehicles(ctx, view, this.sim.traffic.agents);
    drawEgo(ctx, view, this.sim.car.state.pos, this.sim.car.state.heading);
  }
}

/** Training mode: soft pause with the German explanation and the rule. */
export class TrainingDialog {
  readonly root: HTMLElement;
  private onReplay?: (violation: Violation) => void;
  private onContinue?: () => void;
  private current?: Violation;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'overlay training-overlay hidden';
    this.root.innerHTML = `
      <div class="panel">
        <div class="severity" data-ref="severity"></div>
        <h2 data-ref="title"></h2>
        <p class="rule" data-ref="rule"></p>
        <p data-ref="explain" class="explain"></p>
        <div class="row">
          <button data-ref="replay">Wiederholung ansehen (T)</button>
          <button class="primary" data-ref="continue">Weiterfahren (Enter)</button>
        </div>
      </div>`;
    container.appendChild(this.root);
    this.root.querySelector('[data-ref="replay"]')?.addEventListener('click', () => {
      if (this.current) this.onReplay?.(this.current);
    });
    this.root.querySelector('[data-ref="continue"]')?.addEventListener('click', () => this.dismiss());
  }

  handlers(onReplay: (violation: Violation) => void, onContinue: () => void): void {
    this.onReplay = onReplay;
    this.onContinue = onContinue;
  }

  show(violation: Violation): void {
    this.current = violation;
    const set = (ref: string, value: string): void => {
      const element = this.root.querySelector(`[data-ref="${ref}"]`);
      if (element) element.textContent = value;
    };
    set('severity', severityLabel(violation.severity));
    set('title', violation.message);
    set('rule', violation.rule);
    set('explain', EXPLANATIONS[violation.code] ?? '');
    const severity = this.root.querySelector('[data-ref="severity"]') as HTMLElement;
    severity.className = `severity ${violation.severity.toLowerCase()}`;
    this.root.classList.remove('hidden');
  }

  dismiss(): void {
    this.root.classList.add('hidden');
    this.current = undefined;
    this.onContinue?.();
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }
}

/** Extra coaching text per violation, in German. */
export const EXPLANATIONS: Record<string, string> = {
  RIGHT_BEFORE_LEFT:
    'An Kreuzungen ohne Schilder und Ampel gilt rechts vor links. Das Fahrzeug von rechts hat Vorfahrt – auch wenn es später kommt. Immer zuerst nach rechts schauen.',
  RIGHT_OF_WAY:
    'Prüfen Sie die Beschilderung: Zeichen 205 (Vorfahrt achten) und 206 (Stop) bedeuten warten, bis die Fahrbahn frei ist.',
  LEFT_TURN_ONCOMING:
    'Beim Linksabbiegen müssen Sie den entgegenkommenden Verkehr, Radfahrer und Fußgänger durchlassen. Mit eingeschlagenem Blinker an der Fahrbahnmitte warten, Lenkung gerade halten.',
  ROUNDABOUT_ENTRY:
    'Im Kreisverkehr hat der Verkehr im Kreis Vorfahrt. Beim Einfahren nicht blinken, erst vor der Ausfahrt rechts blinken.',
  RED_LIGHT: 'Rot bedeutet: vor der Haltlinie anhalten. Bei Gelb anhalten, wenn es gefahrlos möglich ist.',
  GREEN_ARROW_ROLLING:
    'Der grüne Pfeil auf schwarzem Grund (Zeichen 720) erlaubt das Rechtsabbiegen bei Rot – aber nur nach vollständigem Halt und nur, wenn niemand behindert wird.',
  STOP_SIGN_ROLLING: 'Am Zeichen 206 muss das Fahrzeug stehen – 0 km/h, nicht nur langsam rollen.',
  NO_SHOULDER_CHECK:
    'Doppelte Rückschaupflicht: Spiegel und Blinker vor dem Abbiegen, dann direkt vor dem Abbiegen noch der Schulterblick in den toten Winkel (Q/E).',
  NO_MIRROR_CHECK: 'Vor jedem Manöver zuerst in den Innen- und Außenspiegel schauen (Tasten 1/2/3).',
  INDICATOR_MISSING: 'Jede Fahrtrichtungsänderung rechtzeitig und deutlich anzeigen – innerorts etwa 30 m vorher.',
  INDICATOR_LATE: 'Früher blinken: etwa drei Sekunden bzw. 30 m vor dem Abbiegen.',
  WRONG_LANE_POSITION:
    'Rechts abbiegen: möglichst weit rechts einordnen. Links abbiegen: zur Fahrbahnmitte bzw. in die Linksabbiegerspur.',
  ZEBRA_NOT_YIELDED:
    'Am Fußgängerüberweg haben Fußgänger und Rollstuhlfahrer Vorrang. Mit mäßiger Geschwindigkeit annähern, notfalls anhalten, nicht überholen.',
  BUS_HAZARD:
    'An Bussen mit Warnblinklicht an der Haltestelle nur mit Schrittgeschwindigkeit und ausreichendem Abstand vorbei – notfalls warten.',
  CYCLIST_DISTANCE: 'Beim Überholen von Radfahrern innerorts mindestens 1,5 m, außerorts 2 m Seitenabstand halten.',
  SPEEDING: 'Geschwindigkeit an Verkehr, Sicht und Zone anpassen: innerorts 50, Tempo-30-Zone 30, außerorts 100.',
  SPEEDING_SCHRITTGESCHWINDIGKEIT:
    'Im verkehrsberuhigten Bereich gilt Schrittgeschwindigkeit: etwa 4 bis 7 km/h, Kinder dürfen überall spielen.',
  WRONG_WAY: 'Einbahnstraßen nur in Fahrtrichtung befahren. Zeichen 267 verbietet die Einfahrt.',
  LEVEL_CROSSING: 'Am Andreaskreuz hat der Schienenverkehr Vorrang. Bei Rotlicht oder geschlossener Schranke warten.',
  EMERGENCY_VEHICLE:
    'Bei Blaulicht und Einsatzhorn sofort freie Bahn schaffen: nach rechts fahren, notfalls anhalten, Kreuzungen räumen.',
  PROPERTY_EXIT:
    'Beim Einfahren aus einem Grundstück oder Parkplatz müssen Sie allen anderen Vorrang geben und jede Gefährdung ausschließen.',
  COLLISION: 'Mit mehr Abstand und Blick weiter nach vorn lässt sich so etwas vermeiden.',
  INTERVENTION: 'Der Fahrlehrer musste eingreifen – in der Prüfung bedeutet das sofort „nicht bestanden“.',
  JUNCTION_BLOCKED: 'Nur in die Kreuzung einfahren, wenn Sie sie auch wieder verlassen können (§ 11).',
  TRAM_BLOCKED: 'Gleise freihalten: Straßenbahnen können nicht ausweichen.',
  RECHTSFAHRGEBOT: 'Rechts fahren, links nur zum Überholen.',
  OVERTAKE_RIGHT: 'Überholt wird links. Rechts vorbeifahren ist nur bei stockendem Verkehr erlaubt.',
  HARSH_BRAKING: 'Früher vom Gas gehen und weiter vorausschauen – das spart Sprit und ist angenehmer.',
};
