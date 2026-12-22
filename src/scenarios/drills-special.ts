import { samplePolyline } from '../core/math';
import { node, seg } from '../world/berlin-def';
import type { Simulation } from '../sim/simulation';
import { type Drill, placeEgo, spawnApproaching } from './drill-helpers';

const ZEBRA_ROAD = seg('wes', node('west', 'wes'), node('herm', 'wes'));
const BUS_ROAD = seg('son', node('pflueg', 'son'), node('elsen', 'son'));
const TRAM_ROAD = seg('kms', node('herm', 'kms'), node('weich', 'kms'));
const KIEZ_ROAD = seg('wes', node('weich', 'wes'), node('pflueg', 'wes'));
const PARK_EXIT = 'parkplatz';
const RING_JUNCTION = node('weich', 'ring');

/** Drills that need their own setup instead of the junction factory. */
export const SPECIAL_DRILLS: Drill[] = [
  {
    id: 'zebra',
    title: 'Fußgängerüberweg',
    briefing:
      'Am Zebrastreifen haben Fußgänger Vorrang. Nähern Sie sich mit mäßiger Geschwindigkeit und halten Sie an, wenn jemand queren will.',
    rule: '§ 26 StVO, Zeichen 293',
    watch: ['ZEBRA_NOT_YIELDED', 'COLLISION', 'INTERVENTION', 'SPEEDING'],
    seconds: 70,
    hint: 'Bremsbereit annähern, Fußgänger durchlassen, nicht überholen.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const lanes = [...sim.world.graph.lanes.values()].filter(
        (l) => l.roadId === ZEBRA_ROAD && l.kind === 'CAR' && l.dir === 1,
      );
      const lane = lanes[0];
      if (!lane) return;
      const sample = samplePolyline(lane.path, Math.max(2, 95 - 55));
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      sim.pedestrians.spawnOnCrossing('cross_zebra_wes', { waitSeconds: 3, time: sim.time });
    },
    check(sim: Simulation): { passed: boolean; message: string } | null {
      const zebra = sim.frame.zebraAhead;
      if (zebra && zebra.distance < -8) {
        return { passed: true, message: 'Fußgänger korrekt durchgelassen.' };
      }
      return null;
    },
  },
  {
    id: 'bus_hazard',
    title: 'Bus mit Warnblinklicht',
    briefing:
      'An einem Bus, der mit Warnblinklicht an der Haltestelle steht, darf nur mit Schrittgeschwindigkeit vorbeigefahren werden – notfalls müssen Sie anhalten.',
    rule: '§ 20 Abs. 4 StVO',
    watch: ['BUS_HAZARD', 'COLLISION', 'INTERVENTION'],
    seconds: 70,
    hint: 'Schrittgeschwindigkeit (max. 7 km/h) und mit viel Abstand vorbei.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const lane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === BUS_ROAD && l.kind === 'CAR' && l.dir === 1 && l.rightmost,
      );
      if (!lane) return;
      const sample = samplePolyline(lane.path, Math.max(2, lane.length - 95));
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      const bus = sim.traffic.spawnOnLane('BUS', lane.id, Math.max(4, lane.length - 30));
      if (bus) {
        bus.speed = 0;
        bus.desiredSpeed = 0;
        bus.hazardLights = true;
        bus.dwellUntil = sim.time + 120;
      }
    },
    check(sim: Simulation): { passed: boolean; message: string } | null {
      const stop = sim.frame.stopAhead;
      if (stop && stop.distance < -12) return { passed: true, message: 'Korrekt mit Schrittgeschwindigkeit vorbeigefahren.' };
      return null;
    },
  },
  {
    id: 'tram_stop',
    title: 'Straßenbahnhaltestelle ohne Insel',
    briefing:
      'Die Straßenbahn hält, die Fahrgäste queren die Fahrbahn. Halten Sie an und lassen Sie die Leute über die Straße.',
    rule: '§ 20 Abs. 1 StVO',
    watch: ['COLLISION', 'INTERVENTION', 'ZEBRA_NOT_YIELDED', 'TRAM_BLOCKED'],
    seconds: 80,
    hint: 'Hinter der Straßenbahn anhalten und die Fahrgäste queren lassen.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const lane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === TRAM_ROAD && l.kind === 'CAR' && l.dir === 1 && l.rightmost,
      );
      const tramLane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === TRAM_ROAD && l.kind === 'TRAM' && l.dir === 1,
      );
      if (!lane) return;
      const sample = samplePolyline(lane.path, Math.max(2, 150 - 70));
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      if (tramLane) {
        const tram = sim.traffic.spawnOnLane('TRAM', tramLane.id, 150);
        if (tram) {
          tram.speed = 0;
          tram.desiredSpeed = 0;
          tram.dwellUntil = sim.time + 60;
        }
      }
      sim.pedestrians.spawnOnCrossing('cross_tram_stop_kms', { crossing: true });
      sim.pedestrians.spawnOnCrossing('cross_tram_stop_kms', { fromA: false, waitSeconds: 4, time: sim.time });
    },
    check(sim: Simulation, elapsed: number): { passed: boolean; message: string } | null {
      if (elapsed > 30 && sim.car.state.odometer > 60) {
        return { passed: true, message: 'Fahrgäste korrekt queren lassen.' };
      }
      return null;
    },
  },
  {
    id: 'property_exit',
    title: 'Ausfahrt vom Parkplatz',
    briefing:
      'Sie fahren von einem Parkplatz auf die Straße. Hier müssen Sie allen anderen Vorrang geben und jede Gefährdung ausschließen.',
    rule: '§ 10 StVO',
    watch: ['PROPERTY_EXIT', 'RIGHT_OF_WAY', 'COLLISION', 'INTERVENTION', 'NO_SHOULDER_CHECK', 'INDICATOR_MISSING'],
    seconds: 80,
    hint: 'Weit vortasten, blinken, Schulterblick, alle durchlassen.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      placeEgo(sim, PARK_EXIT, RING_JUNCTION, 24);
      spawnApproaching(sim, seg('ring', node('herm', 'ring'), node('weich', 'ring')), RING_JUNCTION, 75, 'CAR', 45);
      spawnApproaching(sim, seg('ring', node('weich', 'ring'), node('elsen', 'ring')), RING_JUNCTION, 95, 'CAR', 45);
    },
    check(sim: Simulation): { passed: boolean; message: string } | null {
      const junction = sim.frame.junction;
      if (junction?.id === RING_JUNCTION && junction.distance < -14) {
        return { passed: true, message: 'Korrekt eingeordnet und niemanden behindert.' };
      }
      return null;
    },
  },
  {
    id: 'obstacle',
    title: 'Hindernis auf der eigenen Spur',
    briefing:
      'Eine Baustelle blockiert Ihre Spur. Wer das Hindernis auf seiner Seite hat, muss warten – der Gegenverkehr hat Vorrang.',
    rule: '§ 6 StVO',
    watch: ['COLLISION', 'INTERVENTION', 'WRONG_WAY'],
    seconds: 80,
    hint: 'Blinken, abwarten, erst bei freier Strecke vorbeifahren.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const lane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === KIEZ_ROAD && l.kind === 'CAR' && l.dir === 1,
      );
      const oncoming = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === KIEZ_ROAD && l.kind === 'CAR' && l.dir === -1,
      );
      if (!lane) return;
      const sample = samplePolyline(lane.path, 10);
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      const truck = sim.traffic.spawnOnLane('TRUCK', lane.id, Math.min(lane.length - 6, 60));
      if (truck) {
        truck.speed = 0;
        truck.desiredSpeed = 0;
        truck.hazardLights = true;
        truck.dwellUntil = sim.time + 300;
      }
      if (oncoming) spawnApproachingOnLane(sim, oncoming.id, 30);
    },
    check(sim: Simulation, elapsed: number): { passed: boolean; message: string } | null {
      if (elapsed > 12 && sim.car.state.odometer > 75) {
        return { passed: true, message: 'Hindernis korrekt umfahren, Gegenverkehr beachtet.' };
      }
      return null;
    },
  },
  {
    id: 'child',
    title: 'Kind zwischen parkenden Autos',
    briefing:
      'Im Kiez läuft plötzlich ein Kind zwischen parkenden Autos auf die Straße. Fahren Sie so, dass Sie rechtzeitig anhalten können.',
    rule: '§ 1 Abs. 2, § 3 Abs. 2a StVO',
    watch: ['COLLISION', 'INTERVENTION', 'SPEEDING', 'SPEEDING_SCHRITTGESCHWINDIGKEIT'],
    seconds: 60,
    hint: 'Im Tempo-30-Kiez mit Fußgängern rechnen und bremsbereit fahren.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const lane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === KIEZ_ROAD && l.kind === 'CAR' && l.dir === 1,
      );
      if (!lane) return;
      const sample = samplePolyline(lane.path, 6);
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      (sim as Simulation & { childDrill?: { laneId: string; triggered: boolean } }).childDrill = {
        laneId: lane.id,
        triggered: false,
      };
    },
    check(sim: Simulation, elapsed: number): { passed: boolean; message: string } | null {
      const store = sim as Simulation & { childDrill?: { laneId: string; triggered: boolean } };
      const lane = store.childDrill ? sim.world.graph.lanes.get(store.childDrill.laneId) : undefined;
      if (lane && store.childDrill && !store.childDrill.triggered && sim.car.state.odometer > 42) {
        store.childDrill.triggered = true;
        const ahead = samplePolyline(lane.path, Math.min(lane.length - 2, 70));
        const from = { x: ahead.point.x + ahead.tangent.z * 5, z: ahead.point.z - ahead.tangent.x * 5 };
        const to = { x: ahead.point.x - ahead.tangent.z * 5, z: ahead.point.z + ahead.tangent.x * 5 };
        sim.pedestrians.spawnChild(from, to);
      }
      if (elapsed > 14 && sim.car.state.odometer > 95) {
        return { passed: true, message: 'Vorausschauend gefahren und das Kind nicht gefährdet.' };
      }
      return null;
    },
  },
  {
    id: 'level_crossing',
    title: 'Bahnübergang',
    briefing:
      'Vor dem Andreaskreuz hat der Zug immer Vorrang. Bei rotem Blinklicht oder geschlossener Schranke müssen Sie warten.',
    rule: '§ 19 StVO, Zeichen 201',
    watch: ['LEVEL_CROSSING', 'COLLISION', 'INTERVENTION'],
    seconds: 90,
    hint: 'Vor dem Andreaskreuz anhalten, bis die Schranke wieder offen ist.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      // Approach from the Landstraße before the crossing, with room to brake.
      const lane = [...sim.world.graph.lanes.values()].find(
        (l) => l.roadId === 'land_1' && l.kind === 'CAR' && l.dir === 1,
      );
      if (!lane) return;
      const sample = samplePolyline(lane.path, Math.max(2, lane.length - 150));
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      sim.levelCrossingForced = true; // a train is coming
    },
    check(sim: Simulation, elapsed: number): { passed: boolean; message: string } | null {
      // The barrier goes up again once the learner has waited for the train.
      if (elapsed > 24) sim.levelCrossingForced = null;
      const crossing = sim.frame.levelCrossing;
      if (crossing && crossing.distance < -10) return { passed: true, message: 'Bahnübergang korrekt passiert.' };
      return null;
    },
  },
  {
    id: 'autobahn_merge',
    title: 'Auffahren auf die Autobahn',
    briefing:
      'Beschleunigen Sie auf dem Einfädelungsstreifen und fügen Sie sich ein, ohne dass andere bremsen müssen. Blinken und Schulterblick!',
    rule: '§ 18 Abs. 3 StVO',
    watch: ['COLLISION', 'INTERVENTION', 'NO_SHOULDER_CHECK', 'INDICATOR_MISSING'],
    seconds: 90,
    hint: 'Auf Tempo kommen, links blinken, Schulterblick, Lücke nutzen.',
    setup(sim: Simulation): void {
      sim.traffic.reset();
      sim.pedestrians.reset();
      const ramp = [...sim.world.graph.lanes.values()].find((l) => l.roadId === 'ramp_on' && l.kind === 'CAR');
      if (!ramp) return;
      const sample = samplePolyline(ramp.path, 2);
      sim.placeCar(sample.point, Math.atan2(sample.tangent.z, sample.tangent.x));
      const main = [...sim.world.graph.lanes.values()].filter((l) => l.roadId === 'ab_merge' && l.kind === 'CAR');
      main.forEach((lane, i) => {
        if (lane.rightmost) return;
        sim.traffic.spawnOnLane(i % 2 === 0 ? 'CAR' : 'TRUCK', lane.id, 10 + i * 40);
        sim.traffic.spawnOnLane('CAR', lane.id, 90 + i * 30);
      });
    },
    check(sim: Simulation): { passed: boolean; message: string } | null {
      if (sim.frame.zone === 'AUTOBAHN' && sim.car.state.odometer > 120) {
        return { passed: true, message: 'Sauber eingefädelt.' };
      }
      return null;
    },
  },
];

function spawnApproachingOnLane(sim: Simulation, laneId: string, s: number): void {
  const agent = sim.traffic.spawnOnLane('CAR', laneId, s);
  if (agent) agent.speed = 7;
}

