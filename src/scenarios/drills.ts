
import { node, seg } from '../world/berlin-def';
import { type Drill, junctionDrill } from './drill-helpers';
import { SPECIAL_DRILLS } from './drills-special';

// --- ids of the places used by the drills -----------------------------------
const RVL = node('weich', 'wes'); // Tempo-30 Kiez, rechts vor links
const RVL_WEST = seg('wes', node('herm', 'wes'), node('weich', 'wes'));
const RVL_EAST = seg('wes', node('weich', 'wes'), node('pflueg', 'wes'));
const RVL_NORTH = seg('weich', node('weich', 'pan'), node('weich', 'wes'));
const RVL_SOUTH = seg('weich', node('weich', 'wes'), node('weich', 'son'));

const BENT = node('weich', 'son'); // abknickende Vorfahrt
const BENT_WEST = seg('son', node('herm', 'son'), node('weich', 'son'));
const BENT_EAST = seg('son', node('weich', 'son'), node('pflueg', 'son'));
const BENT_NORTH = seg('weich', node('weich', 'wes'), node('weich', 'son'));
const BENT_SOUTH = seg('weich', node('weich', 'son'), node('weich', 'kms'));

const MAIN = node('weich', 'kms'); // Hauptstraße with bike lanes and tram
const MAIN_WEST = seg('kms', node('herm', 'kms'), node('weich', 'kms'));
const MAIN_EAST = seg('kms', node('weich', 'kms'), node('pflueg', 'kms'));

const LIGHTS = node('herm', 'kms'); // Hermannplatz, traffic lights + Grünpfeil
const LIGHTS_NORTH = seg('herm', node('herm', 'son'), node('herm', 'kms'));
const LIGHTS_WEST = seg('kms', node('west', 'kms'), node('herm', 'kms'));
const LIGHTS_EAST = seg('kms', node('herm', 'kms'), node('weich', 'kms'));

const CIRCLE = node('elsen', 'son'); // Kreisverkehr Elsenplatz
const CIRCLE_WEST = seg('son', node('pflueg', 'son'), node('elsen', 'son'));
const CIRCLE_SOUTH = seg('elsen', node('elsen', 'son'), node('elsen', 'kms'));
const CIRCLE_NORTH = seg('elsen', node('elsen', 'wes'), node('elsen', 'son'));


export const DRILLS: Drill[] = [
  // --- rechts vor links -----------------------------------------------------
  junctionDrill({
    id: 'rvl_right',
    title: 'Rechts vor links: Fahrzeug von rechts',
    briefing:
      'Sie fahren im Tempo-30-Kiez geradeaus über die Kreuzung. Von rechts kommt ein Auto. Hier gilt rechts vor links – ohne Schilder, ohne Ampel.',
    rule: '§ 8 Abs. 1 StVO',
    junctionId: RVL,
    approachRoadId: RVL_WEST,
    watch: ['RIGHT_BEFORE_LEFT', 'RIGHT_OF_WAY', 'COLLISION', 'INTERVENTION', 'SPEEDING'],
    startDistance: 42,
    traffic: [
      { roadId: RVL_SOUTH, distance: 42, speedKmh: 22 },
      { roadId: RVL_SOUTH, distance: 86, speedKmh: 22 },
    ],
    hint: 'Blick nach rechts, Geschwindigkeit anpassen, notfalls anhalten.',
  }),
  junctionDrill({
    id: 'rvl_left',
    title: 'Rechts vor links: Fahrzeug von links',
    briefing:
      'Von links kommt ein Auto. Sie haben Vorfahrt – fahren Sie trotzdem vorausschauend und bremsbereit.',
    rule: '§ 8 Abs. 1 StVO',
    junctionId: RVL,
    approachRoadId: RVL_WEST,
    watch: ['COLLISION', 'INTERVENTION', 'SPEEDING'],
    startDistance: 42,
    traffic: [{ roadId: RVL_NORTH, distance: 40, speedKmh: 22 }],
    hint: 'Vorfahrt heißt nicht „blind fahren“: bremsbereit bleiben.',
  }),
  junctionDrill({
    id: 'rvl_left_turn',
    title: 'Rechts vor links: links abbiegen',
    briefing:
      'Biegen Sie links ab. Von rechts kommt ein Fahrzeug, das Vorfahrt hat. Blinken, einordnen, Schulterblick.',
    rule: '§ 8 Abs. 1, § 9 Abs. 1 StVO',
    junctionId: RVL,
    approachRoadId: RVL_WEST,
    watch: ['RIGHT_BEFORE_LEFT', 'RIGHT_OF_WAY', 'INDICATOR_MISSING', 'NO_SHOULDER_CHECK', 'COLLISION', 'INTERVENTION'],
    startDistance: 42,
    traffic: [
      { roadId: RVL_SOUTH, distance: 44, speedKmh: 22 },
      { roadId: RVL_SOUTH, distance: 88, speedKmh: 22 },
    ],
    hint: 'Links blinken, zur Mitte einordnen, Fahrzeug von rechts durchlassen.',
  }),
  junctionDrill({
    id: 'rvl_right_turn',
    title: 'Rechts vor links: rechts abbiegen',
    briefing: 'Biegen Sie rechts ab. Von rechts kommt ein Fahrzeug – prüfen Sie, ob Sie überhaupt kreuzen.',
    rule: '§ 8 Abs. 1, § 9 Abs. 1 StVO',
    junctionId: RVL,
    approachRoadId: RVL_EAST,
    watch: ['INDICATOR_MISSING', 'NO_SHOULDER_CHECK', 'COLLISION', 'INTERVENTION', 'WRONG_LANE_POSITION'],
    startDistance: 42,
    traffic: [{ roadId: RVL_NORTH, distance: 44, speedKmh: 22 }],
    hint: 'Rechts blinken, möglichst weit rechts einordnen, Schulterblick nach rechts.',
  }),
  junctionDrill({
    id: 'rvl_deadlock',
    title: 'Rechts vor links: Patt an der Kreuzung',
    briefing:
      'Alle vier Fahrzeuge kommen gleichzeitig an. Dann hilft nur Verständigung: Blickkontakt, jemand winkt durch, vorsichtig fahren.',
    rule: '§ 8 Abs. 1, § 11 Abs. 3 StVO',
    junctionId: RVL,
    approachRoadId: RVL_WEST,
    startDistance: 42,
    watch: ['COLLISION', 'INTERVENTION', 'RIGHT_BEFORE_LEFT'],
    traffic: [
      { roadId: RVL_SOUTH, distance: 36, speedKmh: 20 },
      { roadId: RVL_NORTH, distance: 36, speedKmh: 20 },
      { roadId: RVL_EAST, distance: 36, speedKmh: 20 },
    ],
    seconds: 95,
    hint: 'Ruhig bleiben, Schritt für Schritt vortasten.',
  }),

  // --- abknickende Vorfahrt -------------------------------------------------
  junctionDrill({
    id: 'bent_follow',
    title: 'Abknickende Vorfahrt: der Vorfahrt folgen',
    briefing:
      'Die Vorfahrtstraße knickt nach rechts ab (Zusatzzeichen 1002). Wenn Sie ihr folgen, müssen Sie blinken – auch wenn Sie Vorfahrt haben.',
    rule: '§ 9 Abs. 1 StVO, Zeichen 306 mit 1002',
    junctionId: BENT,
    approachRoadId: BENT_WEST,
    watch: ['INDICATOR_MISSING', 'INDICATOR_LATE', 'NO_SHOULDER_CHECK', 'COLLISION', 'INTERVENTION'],
    traffic: [{ roadId: BENT_NORTH, distance: 40, speedKmh: 20 }],
    hint: 'Rechts blinken, Schulterblick, dem Verlauf der Vorfahrtstraße folgen.',
  }),
  junctionDrill({
    id: 'bent_leave',
    title: 'Abknickende Vorfahrt: geradeaus weiter',
    briefing:
      'Sie fahren geradeaus und verlassen damit die Vorfahrtstraße. Der Verkehr auf der abknickenden Vorfahrtstraße hat Vorrang.',
    rule: '§ 8, § 9 Abs. 4 StVO',
    junctionId: BENT,
    approachRoadId: BENT_SOUTH,
    watch: ['RIGHT_OF_WAY', 'LEFT_TURN_ONCOMING', 'COLLISION', 'INTERVENTION'],
    traffic: [{ roadId: BENT_WEST, distance: 34, speedKmh: 34 }],
    hint: 'Wer die Vorfahrtstraße verlässt, muss dem Verkehr auf ihr Vorrang geben.',
  }),
  junctionDrill({
    id: 'bent_minor',
    title: 'Abknickende Vorfahrt: aus der Nebenstraße',
    briefing: 'Sie kommen aus der Nebenstraße mit Zeichen 205 und müssen beiden Richtungen der Vorfahrtstraße Vorrang geben.',
    rule: '§ 8 Abs. 2 StVO, Zeichen 205',
    junctionId: BENT,
    approachRoadId: BENT_EAST,
    watch: ['RIGHT_OF_WAY', 'RIGHT_BEFORE_LEFT', 'COLLISION', 'INTERVENTION'],
    startDistance: 45,
    traffic: [
      { roadId: BENT_WEST, distance: 52, speedKmh: 30 },
      { roadId: BENT_WEST, distance: 120, speedKmh: 30 },
      { roadId: BENT_NORTH, distance: 80, speedKmh: 26 },
    ],
    hint: 'Erst heranrollen, dann beide Richtungen prüfen.',
  }),

  // --- left turn against oncoming traffic -----------------------------------
  junctionDrill({
    id: 'left_oncoming',
    title: 'Links abbiegen mit Gegenverkehr',
    briefing:
      'Biegen Sie von der Hauptstraße links ab. Der Gegenverkehr, der geradeaus fährt, hat Vorrang – und Radfahrer sowie Fußgänger ebenfalls.',
    rule: '§ 9 Abs. 3 StVO',
    junctionId: MAIN,
    approachRoadId: MAIN_WEST,
    watch: ['LEFT_TURN_ONCOMING', 'RIGHT_OF_WAY', 'INDICATOR_MISSING', 'NO_SHOULDER_CHECK', 'COLLISION', 'INTERVENTION'],
    startDistance: 50,
    traffic: [
      { roadId: MAIN_EAST, distance: 80, speedKmh: 42 },
      { roadId: MAIN_EAST, distance: 150, speedKmh: 42 },
    ],
    hint: 'Links blinken, zur Mitte einordnen, Gegenverkehr durchlassen, dann zügig abbiegen.',
  }),
  junctionDrill({
    id: 'left_voreinander',
    title: 'Linksabbieger voreinander',
    briefing:
      'Ihnen gegenüber will ebenfalls jemand links abbiegen. Hier wird voreinander abgebogen – Sie fahren aneinander vorbei, ohne sich zu umfahren.',
    rule: '§ 9 Abs. 4 StVO',
    junctionId: MAIN,
    approachRoadId: MAIN_WEST,
    watch: ['COLLISION', 'INTERVENTION', 'INDICATOR_MISSING'],
    traffic: [{ roadId: MAIN_EAST, distance: 48, speedKmh: 28 }],
    hint: 'Beide blinken links und biegen voreinander ab.',
  }),
  junctionDrill({
    id: 'left_lights',
    title: 'Links abbiegen an der Ampel',
    briefing:
      'Grün heißt nicht Vorfahrt: beim Linksabbiegen bei Grün müssen Sie den Gegenverkehr und die Fußgänger durchlassen.',
    rule: '§ 37 Abs. 2, § 9 Abs. 3 StVO',
    junctionId: LIGHTS,
    approachRoadId: LIGHTS_WEST,
    watch: ['RED_LIGHT', 'LEFT_TURN_ONCOMING', 'COLLISION', 'INTERVENTION', 'INDICATOR_MISSING'],
    traffic: [{ roadId: LIGHTS_EAST, distance: 90, speedKmh: 45 }],
    seconds: 110,
    hint: 'Bei Rot an der Haltlinie halten, bei Grün einordnen und Gegenverkehr abwarten.',
  }),

  // --- right turn with cyclists ---------------------------------------------
  junctionDrill({
    id: 'right_cyclist',
    title: 'Rechts abbiegen: Radfahrer geradeaus',
    briefing:
      'Sie biegen rechts ab, auf dem Radweg rechts neben Ihnen fährt ein Radfahrer geradeaus. Der hat Vorrang – Schulterblick ist Pflicht.',
    rule: '§ 9 Abs. 3 StVO',
    junctionId: MAIN,
    approachRoadId: MAIN_WEST,
    watch: ['NO_SHOULDER_CHECK', 'CYCLIST_DISTANCE', 'COLLISION', 'INTERVENTION', 'INDICATOR_MISSING'],
    traffic: [{ roadId: MAIN_WEST, distance: 70, kind: 'BIKE', speedKmh: 18 }],
    hint: 'Rechts blinken, weit rechts einordnen, Schulterblick nach rechts, Radfahrer durchlassen.',
  }),
  junctionDrill({
    id: 'right_pedestrian',
    title: 'Rechts abbiegen: Fußgänger queren',
    briefing: 'Beim Rechtsabbiegen queren Fußgänger die Straße, in die Sie einbiegen. Sie müssen warten.',
    rule: '§ 9 Abs. 3 Satz 3 StVO',
    junctionId: MAIN,
    approachRoadId: MAIN_WEST,
    watch: ['ZEBRA_NOT_YIELDED', 'COLLISION', 'INTERVENTION', 'NO_SHOULDER_CHECK'],
    hint: 'Langsam abbiegen und Fußgängern den Vortritt lassen.',
  }),
  junctionDrill({
    id: 'green_arrow',
    title: 'Grünpfeil (Zeichen 720)',
    briefing:
      'Rechts neben dem roten Licht hängt ein Grünpfeil. Sie dürfen rechts abbiegen – aber nur nach einem vollständigen Halt an der Haltlinie und ohne jemanden zu behindern.',
    rule: '§ 37 Abs. 2 Nr. 1 StVO, Zeichen 720',
    junctionId: LIGHTS,
    approachRoadId: LIGHTS_NORTH,
    watch: ['GREEN_ARROW_ROLLING', 'RED_LIGHT', 'COLLISION', 'INTERVENTION', 'ZEBRA_NOT_YIELDED'],
    seconds: 110,
    hint: 'Vollständig anhalten (0 km/h!), dann vorsichtig rechts abbiegen.',
  }),

  // --- roundabout -----------------------------------------------------------
  junctionDrill({
    id: 'roundabout',
    title: 'Kreisverkehr',
    briefing:
      'Im Kreisverkehr hat der Verkehr im Kreis Vorfahrt. Beim Einfahren nicht blinken, beim Ausfahren rechts blinken.',
    rule: '§ 8 Abs. 1a StVO, Zeichen 215',
    junctionId: CIRCLE,
    approachRoadId: CIRCLE_WEST,
    watch: ['ROUNDABOUT_ENTRY', 'RIGHT_OF_WAY', 'COLLISION', 'INTERVENTION', 'INDICATOR_WRONG'],
    startDistance: 45,
    traffic: [
      { roadId: CIRCLE_SOUTH, distance: 30, speedKmh: 22 },
      { roadId: CIRCLE_NORTH, distance: 55, speedKmh: 24 },
      { roadId: CIRCLE_NORTH, distance: 105, speedKmh: 24 },
    ],
    seconds: 90,
    hint: 'Beim Einfahren nicht blinken – vor der Ausfahrt rechts blinken.',
  }),
];

DRILLS.push(...SPECIAL_DRILLS);

export function drillById(id: string): Drill | undefined {
  return DRILLS.find((d) => d.id === id);
}


export { DrillSession } from './drill-session';
