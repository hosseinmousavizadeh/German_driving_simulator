import './ui/styles.css';
import { EngineSound } from './audio/engine-sound';
import { GameLoop } from './core/loop';
import { SettingsStore, type Settings } from './core/settings';
import { ExamSession } from './exam/exam';
import { CATEGORY_LABELS } from './exam/grading';
import { browserFetcher } from './render/asset-fetcher';
import { ENGINE_WORKLET_FILE, NO_ASSETS, type RenderAssets, loadRenderAssets } from './render/assets';
import { SceneRenderer } from './render/scene';
import type { Violation } from './rules/types';
import { DrillSession, drillById } from './scenarios/drills';
import { Simulation } from './sim/simulation';
import { Controls, type AxisState, type ControlAction } from './vehicle/controls';
import { engineRpm } from './vehicle/engine-rpm';
import { Hud, formatTime } from './ui/hud';
import { Menu, type StartChoice } from './ui/menu';
import { HelpOverlay, MapOverlay, Minimap, TrainingDialog } from './ui/overlays';
import { Progress } from './ui/progress';
import { ReplayViewer } from './ui/replay';
import { ReportScreen } from './ui/report';

type Mode = 'MENU' | 'FREE' | 'EXAM' | 'DRILL';

/**
 * Folder of the optional external assets (public/media), relative to the page. Not under
 * assets/: that folder holds Vite's hashed bundles, which nginx caches as immutable.
 */
const ASSET_ROOT = `${import.meta.env.BASE_URL}media/`;

class App {
  private settingsStore = new SettingsStore();
  private progress = new Progress();
  private sim: Simulation;
  private scene: SceneRenderer;
  private controls = new Controls();
  private hud: Hud;
  private menu: Menu;
  private help: HelpOverlay;
  private map: MapOverlay;
  private minimap: Minimap;
  private training: TrainingDialog;
  private report: ReportScreen;
  private replay: ReplayViewer;
  private loop: GameLoop;
  private mode: Mode = 'MENU';
  private exam?: ExamSession;
  private drill?: DrillSession;
  private drillBanner = '';
  private debug = false;
  private fps = 60;
  private statusLine = '';
  private statusUntil = 0;
  private engineSound: EngineSound;
  private lastInput?: AxisState;

  constructor(
    private canvas: HTMLCanvasElement,
    private ui: HTMLElement,
    private assets: RenderAssets = NO_ASSETS,
  ) {
    const settings = this.settingsStore.value;
    this.sim = new Simulation(settings);
    this.scene = new SceneRenderer(canvas, this.sim, settings, assets);
    this.engineSound = new EngineSound(ASSET_ROOT + ENGINE_WORKLET_FILE, settings.engineSound !== false);
    // Browsers only start audio after a user gesture.
    const unlock = (): void => this.engineSound.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
    this.hud = new Hud(ui);
    this.minimap = new Minimap(ui, this.sim);
    this.help = new HelpOverlay(ui);
    this.map = new MapOverlay(ui, this.sim);
    this.training = new TrainingDialog(ui);
    this.report = new ReportScreen(ui, {
      onReplay: (violation) => this.showReplay(violation),
      onRestart: () => this.start({ kind: this.mode === 'EXAM' ? 'EXAM' : 'FREE' }),
      onMenu: () => this.openMenu(),
    });
    this.replay = new ReplayViewer(ui, this.sim, () => this.loop.setPaused(this.shouldPause()));
    this.menu = new Menu(ui, settings, this.progress, {
      onStart: (choice) => this.start(choice),
      onSettings: (patch) => this.applySettings(patch),
    });

    this.training.handlers(
      (violation) => this.showReplay(violation),
      () => this.loop.setPaused(this.shouldPause()),
    );

    this.controls.attach();
    this.controls.onAction((action) => this.onAction(action));
    this.sim.events.on('violation', (violation) => this.onViolation(violation));
    this.sim.events.on('good', (good) => this.hud.toast(good));

    window.addEventListener('resize', () => this.scene.resize());
    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (_alpha, frameDt) => this.render(frameDt),
    });
    this.hud.setVisible(false);
    this.minimap.setVisible(false);
    this.loop.start();
    this.loop.setPaused(true);
  }

  // --- lifecycle -------------------------------------------------------------
  private applySettings(patch: Partial<Settings>): void {
    const settings = this.settingsStore.patch(patch);
    this.menu.setSettings(settings);
    this.sim.applySettings(settings);
    this.scene.applyWeather(settings);
    this.controls.sensitivity = settings.steeringSensitivity;
    this.exam?.setVoice(settings.voice);
    if (patch.seed !== undefined) {
      this.status('Neue Zufallszahl: beim nächsten Start wird die Welt neu aufgebaut.');
    }
    if (patch.quality !== undefined) this.status('Grafikqualität wirkt nach dem nächsten Neuladen vollständig.');
  }

  private rebuildIfNeeded(): void {
    const settings = this.settingsStore.value;
    if (settings.seed === this.sim.world.graph.seed) return;
    this.scene.dispose();
    // Drop the DOM nodes bound to the old simulation before rebuilding.
    this.minimap.canvas.remove();
    this.map.root.remove();
    this.replay.root.remove();
    this.sim = new Simulation(settings);
    this.scene = new SceneRenderer(this.canvas, this.sim, settings, this.assets);
    this.minimap = new Minimap(this.ui, this.sim);
    this.map = new MapOverlay(this.ui, this.sim);
    this.replay = new ReplayViewer(this.ui, this.sim, () => this.loop.setPaused(this.shouldPause()));
    this.sim.events.on('violation', (violation) => this.onViolation(violation));
    this.sim.events.on('good', (good) => this.hud.toast(good));
    this.scene.resize();
  }

  private start(choice: StartChoice): void {
    this.rebuildIfNeeded();
    this.menu.hide();
    this.report.hide();
    this.training.dismiss();
    this.help.hide();
    this.map.hide();
    this.exam = undefined;
    this.drill = undefined;
    this.drillBanner = '';
    this.hud.setVisible(true);
    this.minimap.setVisible(true);
    const settings = this.settingsStore.value;

    if (choice.kind === 'DRILL') {
      const drill = drillById(choice.id);
      if (!drill) return;
      this.mode = 'DRILL';
      this.sim.traffic.spawning = true;
      this.sim.pedestrians.spawning = true;
      this.sim.reset();
      this.drill = new DrillSession(this.sim, drill);
      this.drill.start();
      this.status(drill.briefing, 11);
    } else if (choice.kind === 'EXAM') {
      this.mode = 'EXAM';
      this.sim.traffic.spawning = true;
      this.sim.pedestrians.spawning = true;
      this.sim.reset();
      this.exam = new ExamSession(this.sim, settings, { cityMinutes: 9 });
      this.status(
        'Sie stehen am rechten Fahrbahnrand. Anfahren: Spiegel (1/2/3), Blinker links (,), ' +
          'Schulterblick (Q), Fahrstufe D (G), dann Gas (W).',
        16,
      );
    } else {
      this.mode = 'FREE';
      this.sim.traffic.spawning = true;
      this.sim.pedestrians.spawning = true;
      this.sim.reset();
      this.status('Zum Losfahren G drücken (Fahrstufe D), dann W = Gas. F1 zeigt die Steuerung, M die Karte.', 12);
    }
    this.scene.setCameraMode('COCKPIT');
    this.loop.setPaused(false);
  }

  private openMenu(): void {
    this.mode = 'MENU';
    this.hud.setVisible(false);
    this.minimap.setVisible(false);
    this.menu.show();
    this.loop.setPaused(true);
  }

  private shouldPause(): boolean {
    return (
      this.mode === 'MENU' ||
      this.menu.visible ||
      this.report.visible ||
      this.replay.visible ||
      this.training.visible ||
      this.help.visible ||
      this.map.visible
    );
  }

  private status(text: string, seconds = 6): void {
    this.statusLine = text;
    this.statusUntil = performance.now() / 1000 + seconds;
  }

  // --- input -----------------------------------------------------------------
  private onAction(action: ControlAction): void {
    const car = this.sim.car;
    switch (action) {
      case 'INDICATOR_LEFT':
        car.toggleIndicator('LEFT');
        break;
      case 'INDICATOR_RIGHT':
        car.toggleIndicator('RIGHT');
        break;
      case 'HAZARD':
        car.setIndicator(car.state.indicator === 'HAZARD' ? 'OFF' : 'HAZARD');
        break;
      case 'GEAR_TOGGLE':
        if (!car.setGear(car.state.gear === 'D' ? 'R' : 'D')) this.status('Gangwechsel nur im Stand.', 3);
        else this.status(car.state.gear === 'R' ? 'Rückwärtsgang (R)' : 'Fahrstufe D', 2);
        break;
      case 'GEAR_N':
        car.setGear('N');
        break;
      case 'GEAR_P':
        car.setGear('P');
        break;
      case 'SHOULDER_LEFT':
        this.sim.observation.shoulderCheck('LEFT', this.sim.time);
        break;
      case 'SHOULDER_RIGHT':
        this.sim.observation.shoulderCheck('RIGHT', this.sim.time);
        break;
      case 'MIRROR_LEFT':
        this.sim.observation.mirrorCheck('LEFT', this.sim.time);
        break;
      case 'MIRROR_INTERIOR':
        this.sim.observation.mirrorCheck('INTERIOR', this.sim.time);
        break;
      case 'MIRROR_RIGHT':
        this.sim.observation.mirrorCheck('RIGHT', this.sim.time);
        break;
      case 'CAMERA':
        this.status(`Kamera: ${cameraLabel(this.scene.cycleCamera())}`, 2);
        break;
      case 'MAP':
        this.map.toggle();
        this.loop.setPaused(this.shouldPause());
        break;
      case 'HELP':
        this.help.toggle();
        this.loop.setPaused(this.shouldPause());
        break;
      case 'PAUSE':
        if (this.mode !== 'MENU') {
          this.loop.setPaused(!this.loop.isPaused);
          this.status(this.loop.isPaused ? 'Pause' : 'Weiter', 2);
        }
        break;
      case 'MENU':
        if (this.replay.visible) this.replay.hide();
        else if (this.training.visible) this.training.dismiss();
        else if (this.report.visible) this.openMenu();
        else if (this.mode === 'MENU') this.menu.hide();
        else this.openMenu();
        break;
      case 'CONTINUE':
        if (this.training.visible) this.training.dismiss();
        else if (this.drill && this.drill.state !== 'RUNNING') this.start({ kind: 'DRILL', id: this.drill.drill.id });
        else if (this.mode === 'EXAM' && this.exam?.phase === 'DONE') this.openMenu();
        break;
      case 'RESET':
        if (this.mode === 'DRILL' && this.drill) this.start({ kind: 'DRILL', id: this.drill.drill.id });
        else if (this.mode !== 'MENU') this.start({ kind: this.mode === 'EXAM' ? 'EXAM' : 'FREE' });
        break;
      case 'REPLAY':
        this.showReplay(this.sim.violations[this.sim.violations.length - 1]);
        break;
      case 'DEBUG':
        this.debug = !this.debug;
        break;
      case 'HORN':
        this.status('Hupe (§ 16 StVO: nur zur Warnung)', 2);
        break;
      case 'SOUND': {
        const on = !this.engineSound.isEnabled;
        this.settingsStore.patch({ engineSound: on });
        this.engineSound.setEnabled(on);
        this.status(on ? 'Motorgeräusch an' : 'Motorgeräusch aus', 2);
        break;
      }
      default:
        break;
    }
  }

  private showReplay(violation?: Violation): void {
    if (!violation) {
      this.status('Keine Situation zum Wiederholen.', 3);
      return;
    }
    this.replay.show(violation.replayFrom ?? violation.time - 8, violation.replayTo ?? violation.time + 2);
    this.loop.setPaused(true);
  }

  private onViolation(violation: Violation): void {
    this.hud.toast(violation);
    const settings = this.settingsStore.value;
    if (settings.trainingMode && this.mode !== 'EXAM' && violation.severity !== 'MINOR') {
      this.training.show(violation);
      this.loop.setPaused(true);
    }
  }

  // --- frame -----------------------------------------------------------------
  private update(dt: number): void {
    if (this.mode === 'MENU') return;
    const input = this.controls.sample(dt, this.sim.car.state.speed);
    this.lastInput = input;
    this.sim.step(input, dt);
    if (this.exam) {
      this.exam.update(dt);
      if (this.exam.phase === 'DONE' && this.exam.protocol && !this.report.visible) {
        const protocol = this.exam.protocol;
        const weakest = Object.entries(protocol.categoryErrors).sort((a, b) => b[1] - a[1])[0];
        this.progress.recordExam({
          date: new Date().toLocaleDateString('de-DE'),
          passed: protocol.passed,
          errors: protocol.counts.ERROR,
          serious: protocol.counts.SERIOUS,
          minutes: Math.round(protocol.durationSeconds / 60),
          weakest: weakest && weakest[1] > 0 ? CATEGORY_LABELS[weakest[0] as keyof typeof CATEGORY_LABELS] : '',
        });
        this.report.show(protocol, 'Prüfungsfahrt Berlin-Neukölln');
        this.loop.setPaused(true);
      }
    }
    if (this.drill) {
      const before = this.drill.state;
      this.drill.update(dt);
      if (before === 'RUNNING' && this.drill.state !== 'RUNNING') {
        const passed = this.drill.state === 'PASSED';
        this.progress.recordDrill(this.drill.drill.id, passed, this.drill.elapsed, this.drill.message);
        this.drillBanner = `${passed ? '✓ Übung bestanden' : '✗ Übung nicht bestanden'} – ${this.drill.message}`;
        this.status(`${this.drillBanner}  ·  Enter = nochmal, Esc = Menü`, 20);
      }
    }
  }

  private render(frameDt: number): void {
    this.fps = this.fps * 0.9 + (1 / Math.max(frameDt, 0.0001)) * 0.1;
    this.updateEngineSound();
    if (this.mode === 'MENU') return;
    this.scene.render(this.lastInput?.throttle ?? 0);
    const now = performance.now() / 1000;
    const info = now < this.statusUntil ? this.statusLine : this.debug ? this.debugLine() : '';
    const subtitle = this.exam?.currentInstruction ?? (this.drill ? this.drill.hint : '');
    this.hud.update(this.sim, {
      mode: this.modeLabel(),
      subtitle: subtitle ?? '',
      info,
      timer: this.timerLabel(),
      errors: this.sim.violations.filter((v) => v.severity !== 'MINOR').length,
      seriousErrors: this.sim.violations.filter((v) => v.severity === 'SERIOUS').length,
      warning: this.mode === 'EXAM' ? this.exam?.warning : undefined,
    });
    this.minimap.draw(this.routePoints());
    if (this.map.visible) this.map.draw();
  }

  private updateEngineSound(): void {
    const state = this.sim.car.state;
    const throttle = this.lastInput?.throttle ?? 0;
    const audible = this.mode !== 'MENU' && !this.loop.isPaused;
    this.engineSound.update(engineRpm(state.speed, throttle, state.gear), throttle, audible);
  }

  private routePoints(): { x: number; z: number }[] {
    return this.exam ? this.exam.routePreview() : [];
  }

  private modeLabel(): string {
    if (this.mode === 'EXAM') return `Prüfungsfahrt · ${this.exam?.manoeuvreName ?? phaseLabel(this.exam?.phase)}`;
    if (this.mode === 'DRILL') return `Übung · ${this.drill?.drill.title ?? ''}`;
    return 'Freies Fahren';
  }

  private timerLabel(): string {
    if (this.mode === 'DRILL' && this.drill) {
      return `${formatTime(this.drill.elapsed)} / ${formatTime(this.drill.drill.seconds)}`;
    }
    return formatTime(this.sim.time);
  }

  private debugLine(): string {
    const stats = this.scene.stats();
    const frame = this.sim.frame;
    const junction = frame.junction;
    return [
      `${this.fps.toFixed(0)} fps`,
      `${stats.agents} Agenten`,
      `${stats.draws} draws`,
      `Spur ${frame.laneId ?? '—'}`,
      junction ? `${junction.id} ${junction.control} ${junction.manoeuvre} ${junction.distance.toFixed(1)} m` : 'keine Kreuzung',
      `Blick: ${this.sim.observation.recent(1)[0]?.kind ?? '—'}`,
    ].join('  ·  ');
  }
}

function cameraLabel(mode: string): string {
  return mode === 'COCKPIT' ? 'Cockpit' : mode === 'CHASE' ? 'Verfolger' : 'Vogelperspektive';
}

function phaseLabel(phase?: string): string {
  switch (phase) {
    case 'INTRO':
      return 'Losfahren';
    case 'CITY':
      return 'Stadtfahrt';
    case 'MANOEUVRE':
      return 'Grundfahraufgabe';
    case 'PULL_OVER':
      return 'Anhalten';
    case 'DONE':
      return 'Protokoll';
    default:
      return '';
  }
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
// Optional art and sound; anything that fails to load falls back to the procedural look.
void loadRenderAssets(ASSET_ROOT, browserFetcher()).then(({ assets, report }) => {
  if (report.failed.length > 0) console.warn('Assets not loaded, using fallbacks:', report.failed);
  new App(canvas, ui, assets);
});
