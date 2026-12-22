// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { SIM_DT } from '../src/core/loop';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import { grade } from '../src/exam/grading';
import { ExamSession } from '../src/exam/exam';
import { DRILLS, DrillSession, drillById } from '../src/scenarios/drills';
import { Simulation } from '../src/sim/simulation';
import { Hud } from '../src/ui/hud';
import { Menu } from '../src/ui/menu';
import { EXPLANATIONS, HelpOverlay, MapOverlay, Minimap, TrainingDialog } from '../src/ui/overlays';
import { Progress } from '../src/ui/progress';
import { ReportScreen } from '../src/ui/report';
import type { Violation } from '../src/rules/types';

let container: HTMLElement;
let sim: Simulation;

beforeEach(() => {
  document.body.innerHTML = '<div id="ui"></div>';
  container = document.getElementById('ui') as HTMLElement;
  sim = new Simulation({ ...DEFAULT_SETTINGS, density: 'LOW' });
});

const violation: Violation = {
  id: 'v1',
  code: 'RIGHT_BEFORE_LEFT',
  severity: 'SERIOUS',
  category: 'VERKEHRSBEOBACHTUNG',
  task: 'KREUZUNG',
  time: 12,
  message: 'Rechts vor links missachtet.',
  rule: '§ 8 Abs. 1 Satz 1 StVO',
  replayFrom: 4,
  replayTo: 14,
};

describe('HUD', () => {
  it('renders and updates without touching WebGL', () => {
    const hud = new Hud(container);
    sim.car.setGear('D');
    for (let i = 0; i < 120; i++) sim.step({ throttle: 0.4, brake: 0, steer: 0, handbrake: false }, SIM_DT);
    hud.update(sim, { mode: 'Freies Fahren', subtitle: 'Folgen Sie dem Straßenverlauf.', errors: 1, seriousErrors: 0 });
    const text = hud.root.textContent ?? '';
    expect(text).toContain('km/h');
    expect(text).toContain('Freies Fahren');
    expect(text).toContain('Folgen Sie dem Straßenverlauf.');
    expect(hud.root.querySelector('.limit-sign')?.textContent).toMatch(/^\d+$/);
  });

  it('shows a violation toast with the rule reference', () => {
    const hud = new Hud(container);
    hud.toast(violation);
    const toast = hud.root.querySelector('.toast');
    expect(toast?.textContent).toContain('Rechts vor links missachtet.');
    expect(toast?.textContent).toContain('§ 8');
    expect(toast?.className).toContain('serious');
  });

  it('marks fresh mirror and shoulder checks', () => {
    const hud = new Hud(container);
    sim.observation.shoulderCheck('RIGHT', sim.time);
    hud.update(sim, { mode: 'x', subtitle: '', errors: 0, seriousErrors: 0 });
    expect(hud.root.querySelector('[data-look="SHOULDER_RIGHT"]')?.className).toContain('fresh');
    expect(hud.root.querySelector('[data-look="SHOULDER_LEFT"]')?.className).not.toContain('fresh');
  });
});

describe('menu', () => {
  it('lists every drill and the settings', () => {
    const choices: string[] = [];
    const menu = new Menu(container, DEFAULT_SETTINGS, new Progress(), {
      onStart: (choice) => choices.push(choice.kind === 'DRILL' ? `DRILL:${choice.id}` : choice.kind),
      onSettings: () => undefined,
    });
    expect(menu.root.querySelectorAll('[data-drill]').length).toBe(DRILLS.length);
    (menu.root.querySelector('[data-start="EXAM"]') as HTMLElement).click();
    (menu.root.querySelector('[data-drill="rvl_right"]') as HTMLElement).click();
    expect(choices).toEqual(['EXAM', 'DRILL:rvl_right']);
    expect(menu.root.textContent).toContain('Verkehrsdichte');
  });

  it('reports settings changes', () => {
    const patches: unknown[] = [];
    const menu = new Menu(container, DEFAULT_SETTINGS, new Progress(), {
      onStart: () => undefined,
      onSettings: (patch) => patches.push(patch),
    });
    const select = menu.root.querySelector('[data-setting="density"]') as HTMLSelectElement;
    select.value = 'HIGH';
    select.dispatchEvent(new Event('change'));
    const toggle = menu.root.querySelector('[data-setting="voice"]') as HTMLInputElement;
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    expect(patches).toEqual([{ density: 'HIGH' }, { voice: false }]);
  });
});

describe('overlays', () => {
  it('toggles help and map', () => {
    const help = new HelpOverlay(container);
    expect(help.visible).toBe(false);
    help.toggle();
    expect(help.visible).toBe(true);
    expect(help.root.textContent).toContain('Schulterblick');
    const map = new MapOverlay(container, sim);
    map.toggle();
    expect(map.visible).toBe(true);
    expect(map.root.textContent).toContain('Rechts vor links');
  });

  it('explains violations in German in the training dialog', () => {
    const dialog = new TrainingDialog(container);
    dialog.show(violation);
    expect(dialog.visible).toBe(true);
    expect(dialog.root.textContent).toContain('§ 8');
    expect(dialog.root.textContent).toContain(EXPLANATIONS.RIGHT_BEFORE_LEFT.slice(0, 30));
    dialog.dismiss();
    expect(dialog.visible).toBe(false);
  });

  it('has a German explanation for the important violation codes', () => {
    for (const code of [
      'RIGHT_BEFORE_LEFT',
      'RED_LIGHT',
      'GREEN_ARROW_ROLLING',
      'NO_SHOULDER_CHECK',
      'ZEBRA_NOT_YIELDED',
      'ROUNDABOUT_ENTRY',
      'PROPERTY_EXIT',
      'BUS_HAZARD',
      'CYCLIST_DISTANCE',
      'LEVEL_CROSSING',
    ]) {
      expect(EXPLANATIONS[code], code).toBeTruthy();
    }
  });

  it('creates the minimap canvas', () => {
    const minimap = new Minimap(container, sim);
    expect(minimap.canvas.width).toBe(230);
    minimap.draw(); // jsdom has no 2D context: must not throw
  });
});

describe('report screen', () => {
  it('renders the protocol grid and replay buttons', () => {
    const replays: Violation[] = [];
    const report = new ReportScreen(container, {
      onReplay: (v) => replays.push(v),
      onRestart: () => undefined,
      onMenu: () => undefined,
    });
    const protocol = grade({
      violations: [violation],
      goodMarks: [],
      durationSeconds: 640,
      distanceMetres: 5400,
      errorsToFail: 3,
      tasksCompleted: ['KREUZUNG', 'KREISVERKEHR'],
      manoeuvres: [{ name: 'Gefahrenbremsung', passed: true, attempts: 1, note: '7.2 m/s²' }],
    });
    report.show(protocol);
    expect(report.visible).toBe(true);
    const text = report.root.textContent ?? '';
    expect(text).toContain('Nicht bestanden');
    expect(text).toContain('Verkehrsbeobachtung');
    expect(text).toContain('Gefahrenbremsung');
    expect(text).toContain('5.4 km');
    (report.root.querySelector('[data-replay="0"]') as HTMLElement).click();
    expect(replays[0]?.code).toBe('RIGHT_BEFORE_LEFT');
  });
});

describe('exam and drills', () => {
  it('starts an exam, speaks German and plans a route', () => {
    const exam = new ExamSession(sim, { ...DEFAULT_SETTINGS, voice: false }, { cityMinutes: 0.2 });
    expect(exam.currentInstruction).toContain('Prüfer');
    sim.car.setGear('D');
    for (let i = 0; i < 60 * 30; i++) {
      sim.step({ throttle: 0.45, brake: 0, steer: 0, handbrake: false }, SIM_DT);
      exam.update(SIM_DT);
    }
    expect(['CITY', 'MANOEUVRE', 'PULL_OVER', 'DONE']).toContain(exam.phase);
    expect(exam.routePreview().length).toBeGreaterThan(10);
    const protocol = exam.finish();
    expect(protocol.durationSeconds).toBeGreaterThan(20);
    expect(typeof protocol.passed).toBe('boolean');
  });

  it('sets up every drill without throwing and keeps the car on a lane', () => {
    for (const drill of DRILLS) {
      const session = new DrillSession(sim, drill);
      session.start();
      sim.car.setGear('D');
      for (let i = 0; i < 60 * 3; i++) {
        sim.step({ throttle: 0.3, brake: 0, steer: 0, handbrake: false }, SIM_DT);
        session.update(SIM_DT);
      }
      expect(Number.isFinite(sim.car.state.pos.x), drill.id).toBe(true);
      expect(sim.frame.laneId, drill.id).toBeTruthy();
    }
  });

  it('does not pass a drill before the car has driven anywhere', () => {
    for (const id of ['rvl_right', 'left_oncoming', 'roundabout', 'green_arrow']) {
      const session = new DrillSession(sim, drillById(id)!);
      session.start();
      expect(sim.car.state.odometer, id).toBeLessThan(1);
      for (let i = 0; i < 30; i++) {
        sim.step({ throttle: 0, brake: 1, steer: 0, handbrake: true }, SIM_DT);
        session.update(SIM_DT);
      }
      expect(session.state, id).toBe('RUNNING');
    }
  });

  it('fails a drill when the watched rule is broken', () => {
    const drill = drillById('rvl_right');
    expect(drill).toBeTruthy();
    const session = new DrillSession(sim, drill!);
    session.start();
    sim.violations.push({ ...violation, time: sim.time });
    session.update(SIM_DT);
    expect(session.state).toBe('FAILED');
    expect(session.message).toContain('§ 8');
  });

  it('stores drill progress in localStorage', () => {
    const progress = new Progress();
    progress.recordDrill('rvl_right', true, 31.4, 'Sauber gefahren.');
    expect(new Progress().drill('rvl_right').passes).toBe(1);
    expect(new Progress().drill('rvl_right').bestSeconds).toBe(31);
  });
});
