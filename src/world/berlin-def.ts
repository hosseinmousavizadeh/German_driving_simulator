import { type Vec2, smoothPolyline, v2 } from '../core/math';
import type { JunctionDef, MapDefinition } from './graph';
import { type RoadStyle, type StreetSpec, roadFrom, streetRoads } from './street-spec';
import type { Approach, Feature, JunctionControl, PrioritySign, Road, SignalProgram } from './types';

/**
 * "Berlin-Neukölln" district: a Hauptstraße with tram, a Tempo-30 Kiez, a roundabout,
 * abknickende Vorfahrt, a one-way street, a Spielstraße, a car park exit, then out of town
 * onto a Landstraße with a level crossing and a short Autobahn loop back.
 */

// --- grid axes ---------------------------------------------------------------
const NS: { id: string; x: number }[] = [
  { id: 'west', x: -600 },
  { id: 'herm', x: -420 },
  { id: 'weich', x: -120 },
  { id: 'pflueg', x: 60 },
  { id: 'elsen', x: 260 },
  { id: 'spiel', x: 430 },
  { id: 'ost', x: 600 },
];
const EW: { id: string; z: number }[] = [
  { id: 'pan', z: -560 },
  { id: 'wes', z: -400 },
  { id: 'son', z: -230 },
  { id: 'kms', z: 0 },
  { id: 'ring', z: 260 },
];

export const node = (ns: string, ew: string): string => `${ns}_${ew}`;
export const seg = (street: string, a: string, b: string): string => `${street}@${a}-${b}`;

const CITY: RoadStyle = { zone: 'INNERORTS', lanes: 1, sidewalk: true, buildings: true };
const KIEZ: RoadStyle = { zone: 'TEMPO30', lanes: 1, parking: true, sidewalk: true, buildings: true };

const STREETS: StreetSpec[] = [
  {
    id: 'kms',
    name: 'Karl-Marx-Straße',
    nodes: ['west', 'herm', 'weich', 'pflueg', 'elsen', 'spiel', 'ost'].map((n) => node(n, 'kms')),
    style: { ...CITY, tram: true, bikeLane: 'BOTH', parking: true, laneWidth: 3.4 },
  },
  {
    id: 'son',
    name: 'Sonnenallee',
    nodes: ['west', 'herm', 'weich', 'pflueg', 'elsen', 'spiel', 'ost'].map((n) => node(n, 'son')),
    style: { ...CITY, bikeLane: 'BOTH', parking: true },
  },
  {
    id: 'wes',
    name: 'Weserstraße',
    nodes: ['west', 'herm', 'weich', 'pflueg', 'elsen', 'spiel', 'ost'].map((n) => node(n, 'wes')),
    style: KIEZ,
  },
  {
    id: 'pan',
    name: 'Pannierstraße',
    nodes: ['west', 'herm', 'weich', 'pflueg', 'elsen', 'ost'].map((n) => node(n, 'pan')),
    style: KIEZ,
  },
  {
    id: 'ring',
    name: 'Neuköllner Ring',
    nodes: ['west', 'herm', 'weich', 'elsen', 'ost'].map((n) => node(n, 'ring')),
    style: { ...CITY, lanes: 1, parking: false },
  },
  {
    id: 'west',
    name: 'Westkante',
    nodes: ['pan', 'wes', 'son', 'kms', 'ring'].map((e) => node('west', e)),
    style: { ...CITY, parking: true },
  },
  {
    id: 'herm',
    name: 'Hermannstraße',
    nodes: ['pan', 'wes', 'son', 'kms', 'ring'].map((e) => node('herm', e)),
    style: { ...CITY, bikeLane: 'BOTH', parking: true, laneWidth: 3.4 },
  },
  {
    id: 'weich',
    name: 'Weichselstraße',
    nodes: ['pan', 'wes', 'son', 'kms', 'ring'].map((e) => node('weich', e)),
    style: KIEZ,
    segments: {
      [`${node('weich', 'son')}-${node('weich', 'kms')}`]: { zone: 'INNERORTS', parking: true },
      [`${node('weich', 'kms')}-${node('weich', 'ring')}`]: { zone: 'INNERORTS', parking: true },
    },
  },
  {
    id: 'pflueg',
    name: 'Pflügerstraße',
    nodes: ['pan', 'wes', 'son', 'kms'].map((e) => node('pflueg', e)),
    // Declared north -> south, so BACKWARD keeps the northbound lane: Einbahnstraße northwards.
    style: { ...KIEZ, oneWay: 'BACKWARD' },
    segments: { [`${node('pflueg', 'son')}-${node('pflueg', 'kms')}`]: { zone: 'INNERORTS' } },
  },
  {
    id: 'elsen',
    name: 'Elsenstraße',
    nodes: ['pan', 'wes', 'son', 'kms', 'ring'].map((e) => node('elsen', e)),
    style: { ...CITY, bikeLane: 'BOTH', parking: true },
  },
  {
    id: 'spiel',
    name: 'Mainzer Weg',
    nodes: [node('spiel', 'wes'), node('spiel', 'son'), node('spiel', 'kms')],
    style: { zone: 'LIVING_STREET', lanes: 1, laneWidth: 2.6, sidewalk: false, buildings: true },
  },
  {
    id: 'ost',
    name: 'Ostkante',
    nodes: ['pan', 'wes', 'son', 'kms', 'ring'].map((e) => node('ost', e)),
    style: { ...CITY, parking: true },
  },
];

// --- junction control --------------------------------------------------------
interface JSpec {
  control: JunctionControl;
  name?: string;
  /** Street id whose roads carry the priority sign. */
  priorityStreet?: string;
  /** Sign on the minor approaches. */
  minorSign?: PrioritySign;
  /** Abknickende Vorfahrt, as [roadId coming in, roadId the priority bends into]. */
  bent?: [string, string];
  radius?: number;
  islandRadius?: number;
  oppositeLeftTurn?: 'VOREINANDER' | 'HINTEREINANDER';
  /** Street that gets the long green phase. */
  mainStreet?: string;
  /** Roads whose approach carries a Grünpfeil (Zeichen 720). */
  greenArrow?: string[];
  /** Roads whose approach has a zebra crossing right before the junction. */
  zebra?: string[];
}

const G: Record<string, JSpec> = {
  // Karl-Marx-Straße, the Hauptstraße
  [node('west', 'kms')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'kms', minorSign: 'GIVE_WAY' },
  [node('herm', 'kms')]: {
    control: 'TRAFFIC_LIGHT',
    name: 'Hermannplatz',
    mainStreet: 'kms',
    priorityStreet: 'kms',
    minorSign: 'GIVE_WAY',
    greenArrow: [seg('herm', node('herm', 'son'), node('herm', 'kms'))],
    oppositeLeftTurn: 'HINTEREINANDER',
  },
  [node('weich', 'kms')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'kms', minorSign: 'GIVE_WAY' },
  [node('pflueg', 'kms')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'kms', minorSign: 'GIVE_WAY' },
  [node('elsen', 'kms')]: {
    control: 'TRAFFIC_LIGHT',
    name: 'Elsenkreuzung',
    mainStreet: 'kms',
    priorityStreet: 'kms',
    minorSign: 'GIVE_WAY',
  },
  [node('spiel', 'kms')]: { control: 'EXIT_FROM_PROPERTY', priorityStreet: 'kms', minorSign: 'GIVE_WAY' },
  [node('ost', 'kms')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'kms', minorSign: 'GIVE_WAY' },

  // Sonnenallee
  [node('west', 'son')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'son', minorSign: 'GIVE_WAY' },
  [node('herm', 'son')]: {
    control: 'TRAFFIC_LIGHT_OFF',
    name: 'Hermannstraße / Sonnenallee',
    mainStreet: 'herm',
    priorityStreet: 'herm',
    minorSign: 'GIVE_WAY',
  },
  [node('weich', 'son')]: {
    control: 'PRIORITY_SIGNED',
    name: 'Abknickende Vorfahrt Sonnenallee',
    bent: [
      seg('son', node('herm', 'son'), node('weich', 'son')),
      seg('weich', node('weich', 'son'), node('weich', 'kms')),
    ],
    minorSign: 'GIVE_WAY',
  },
  [node('pflueg', 'son')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'son', minorSign: 'GIVE_WAY' },
  [node('elsen', 'son')]: {
    control: 'ROUNDABOUT',
    name: 'Elsenplatz',
    radius: 19,
    islandRadius: 9,
    minorSign: 'GIVE_WAY',
  },
  [node('spiel', 'son')]: { control: 'EXIT_FROM_PROPERTY', priorityStreet: 'son', minorSign: 'GIVE_WAY' },
  [node('ost', 'son')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'son', minorSign: 'GIVE_WAY' },

  // Tempo-30 Kiez: rechts vor links
  [node('west', 'wes')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'west', minorSign: 'GIVE_WAY' },
  [node('herm', 'wes')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'herm', minorSign: 'STOP' },
  [node('weich', 'wes')]: { control: 'RIGHT_BEFORE_LEFT' },
  [node('pflueg', 'wes')]: { control: 'RIGHT_BEFORE_LEFT' },
  [node('elsen', 'wes')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'elsen', minorSign: 'GIVE_WAY' },
  [node('spiel', 'wes')]: { control: 'EXIT_FROM_PROPERTY' },
  [node('ost', 'wes')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ost', minorSign: 'GIVE_WAY' },

  [node('west', 'pan')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'west', minorSign: 'GIVE_WAY' },
  [node('herm', 'pan')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'herm', minorSign: 'GIVE_WAY' },
  [node('weich', 'pan')]: { control: 'RIGHT_BEFORE_LEFT' },
  [node('pflueg', 'pan')]: { control: 'RIGHT_BEFORE_LEFT' },
  [node('elsen', 'pan')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'elsen', minorSign: 'GIVE_WAY' },
  [node('ost', 'pan')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ost', minorSign: 'GIVE_WAY' },

  // Ring
  [node('west', 'ring')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ring', minorSign: 'GIVE_WAY' },
  [node('herm', 'ring')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'herm', minorSign: 'GIVE_WAY' },
  [node('weich', 'ring')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ring', minorSign: 'STOP' },
  [node('elsen', 'ring')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ring', minorSign: 'GIVE_WAY' },
  [node('ost', 'ring')]: { control: 'PRIORITY_SIGNED', priorityStreet: 'ring', minorSign: 'GIVE_WAY' },
};

// --- out of town: Landstraße, level crossing, Autobahn ----------------------
const RURAL: RoadStyle = { zone: 'AUSSERORTS', lanes: 1, laneWidth: 3.5, sidewalk: false };
const AUTOBAHN: RoadStyle = { zone: 'AUTOBAHN', lanes: 2, laneWidth: 3.75, sidewalk: false, oneWay: 'FORWARD' };

const EXTRA_NODES: { id: string; pos: Vec2; control: JunctionControl; name?: string; radius?: number }[] = [
  { id: 'ortsausgang', pos: v2(260, 430), control: 'LINK', name: 'Ortsausgang' },
  { id: 'bue', pos: v2(690, 795), control: 'LINK', name: 'Bahnübergang' },
  { id: 'auffahrt', pos: v2(1080, 980), control: 'LINK', name: 'Auffahrt A100' },
  { id: 'ab_in', pos: v2(1240, 1130), control: 'LINK', radius: 2 },
  { id: 'ab_mid', pos: v2(1520, 1150), control: 'LINK', radius: 2 },
  { id: 'ab_out', pos: v2(1850, 1150), control: 'LINK', radius: 2 },
  { id: 'ab_end', pos: v2(2150, 1150), control: 'LINK', radius: 2 },
  { id: 'abfahrt', pos: v2(2010, 1010), control: 'LINK', name: 'Abfahrt Neukölln' },
  { id: 'ortseingang', pos: v2(690, 330), control: 'LINK', name: 'Ortseingang' },
];

function extraRoads(): Road[] {
  const roads: Road[] = [];
  roads.push(
    roadFrom('exit_south', 'Elsenstraße', node('elsen', 'ring'), 'ortsausgang', [v2(260, 260), v2(260, 430)], {
      ...CITY,
      parking: false,
    }),
    roadFrom(
      'land_1',
      'B 96a',
      'ortsausgang',
      'bue',
      smoothPolyline([v2(260, 430), v2(300, 560), v2(390, 680), v2(540, 760), v2(690, 795)], 5),
      RURAL,
    ),
    roadFrom(
      'land_2',
      'B 96a',
      'bue',
      'auffahrt',
      smoothPolyline([v2(690, 795), v2(850, 820), v2(980, 880), v2(1080, 980)], 5),
      RURAL,
    ),
    roadFrom(
      'ramp_on',
      'Auffahrt A 100',
      'auffahrt',
      'ab_in',
      smoothPolyline([v2(1080, 980), v2(1150, 1040), v2(1240, 1130)], 4),
      { zone: 'AUSSERORTS', lanes: 1, laneWidth: 3.6, sidewalk: false, oneWay: 'FORWARD', speedLimit: 80 },
    ),
    // Three lanes: the right one is the acceleration lane that ends at ab_mid (Reißverschluss).
    roadFrom('ab_merge', 'A 100', 'ab_in', 'ab_mid', [v2(1240, 1130), v2(1520, 1150)], {
      ...AUTOBAHN,
      lanes: 3,
    }),
    roadFrom('ab_main', 'A 100', 'ab_mid', 'ab_out', [v2(1520, 1150), v2(1850, 1150)], AUTOBAHN),
    roadFrom('ab_tail', 'A 100', 'ab_out', 'ab_end', [v2(1850, 1150), v2(2150, 1150)], AUTOBAHN),
    roadFrom(
      'ramp_off',
      'Abfahrt Neukölln',
      'ab_out',
      'abfahrt',
      smoothPolyline([v2(1850, 1150), v2(1950, 1120), v2(2010, 1010)], 4),
      { zone: 'AUSSERORTS', lanes: 1, laneWidth: 3.6, sidewalk: false, oneWay: 'FORWARD', speedLimit: 60 },
    ),
    roadFrom(
      'land_3',
      'B 96a',
      'abfahrt',
      'ortseingang',
      smoothPolyline(
        [v2(2010, 1010), v2(1900, 880), v2(1600, 760), v2(1250, 620), v2(950, 470), v2(760, 380), v2(690, 330)],
        5,
      ),
      { ...RURAL, oneWay: 'FORWARD' },
    ),
    roadFrom(
      'enter_city',
      'Ostkante',
      'ortseingang',
      node('ost', 'ring'),
      smoothPolyline([v2(690, 330), v2(640, 300), v2(600, 260)], 4),
      { ...CITY, oneWay: 'FORWARD', parking: false },
    ),
    // Car park with its lowered kerb exit (§10) and perpendicular bays for the manoeuvre tasks.
    roadFrom('parkplatz', 'Parkplatz Hertzbergstraße', 'pp_in', node('weich', 'ring'), [v2(-120, 360), v2(-120, 260)], {
      zone: 'INNERORTS',
      lanes: 1,
      laneWidth: 3.2,
      sidewalk: false,
      property: true,
      speedLimit: 10,
    }),
  );
  return roads;
}

function autoSignalProgram(roads: Road[], junctionId: string, mainStreet: string, offset: number): SignalProgram {
  const touching = roads.filter((r) => r.from === junctionId || r.to === junctionId);
  const main = touching.filter((r) => r.id.startsWith(`${mainStreet}@`)).map((r) => r.id);
  const side = touching.filter((r) => !r.id.startsWith(`${mainStreet}@`)).map((r) => r.id);
  const phases = [{ green: main, duration: 24 }];
  if (side.length > 0) phases.push({ green: side, duration: 15 });
  return { phases, amber: 3, redAmber: 1.5, offset };
}

export function berlinMapDefinition(seed: number): MapDefinition {
  const positions = new Map<string, Vec2>();
  for (const ns of NS) for (const ew of EW) positions.set(node(ns.id, ew.id), v2(ns.x, ew.z));
  for (const extra of EXTRA_NODES) positions.set(extra.id, extra.pos);
  positions.set('pp_in', v2(-120, 360));

  const roads: Road[] = [];
  for (const street of STREETS) roads.push(...streetRoads(street, positions));
  roads.push(...extraRoads());

  const approachOverrides: Record<string, Record<string, Partial<Approach>>> = {};
  const junctions: JunctionDef[] = [];
  let signalOffset = 0;

  for (const [id, spec] of Object.entries(G)) {
    const pos = positions.get(id);
    if (!pos) continue;
    const touching = roads.filter((r) => r.from === id || r.to === id);
    if (touching.length === 0) continue;
    for (const road of touching) {
      const isPriority = spec.priorityStreet !== undefined && road.id.startsWith(`${spec.priorityStreet}@`);
      if (spec.control === 'PRIORITY_SIGNED' || spec.control === 'TRAFFIC_LIGHT' || spec.control === 'TRAFFIC_LIGHT_OFF') {
        road.signAt[id] = isPriority ? 'PRIORITY' : spec.minorSign ?? 'GIVE_WAY';
      } else if (spec.control === 'ROUNDABOUT') {
        road.signAt[id] = 'GIVE_WAY';
      } else if (spec.control === 'EXIT_FROM_PROPERTY') {
        road.signAt[id] = isPriority ? 'PRIORITY' : 'NONE';
      } else {
        road.signAt[id] = 'NONE';
      }
    }
    if (spec.bent) {
      const [a, b] = spec.bent;
      for (const road of touching) road.signAt[id] = road.id === a || road.id === b ? 'PRIORITY' : spec.minorSign ?? 'GIVE_WAY';
    }
    const overrides: Record<string, Partial<Approach>> = {};
    for (const roadId of spec.greenArrow ?? []) overrides[roadId] = { ...overrides[roadId], greenArrowSign: true };
    for (const roadId of spec.zebra ?? []) overrides[roadId] = { ...overrides[roadId], zebra: true };
    if (Object.keys(overrides).length > 0) approachOverrides[id] = overrides;

    const def: JunctionDef = {
      id,
      pos,
      control: spec.control,
      name: spec.name,
      oppositeLeftTurn: spec.oppositeLeftTurn ?? 'VOREINANDER',
    };
    if (spec.radius !== undefined) def.radius = spec.radius;
    if (spec.islandRadius !== undefined) def.islandRadius = spec.islandRadius;
    if (spec.bent) def.bentPriority = { from: spec.bent[0], to: spec.bent[1] };
    if (spec.control === 'TRAFFIC_LIGHT' || spec.control === 'TRAFFIC_LIGHT_OFF') {
      def.signalProgram = autoSignalProgram(roads, id, spec.mainStreet ?? spec.priorityStreet ?? '', signalOffset);
      signalOffset += 9;
    }
    junctions.push(def);
  }

  for (const extra of EXTRA_NODES) {
    const def: JunctionDef = { id: extra.id, pos: extra.pos, control: extra.control, name: extra.name };
    if (extra.radius !== undefined) def.radius = extra.radius;
    junctions.push(def);
  }
  junctions.push({ id: 'pp_in', pos: v2(-120, 360), control: 'LINK', radius: 2, name: 'Parkplatz' });

  // A car park exit has no sign at all: the driver leaving it yields to everyone (§10).
  const pp = roads.find((r) => r.id === 'parkplatz');
  if (pp) pp.signAt[node('weich', 'ring')] = 'NONE';

  const features: Feature[] = buildFeatures();
  return {
    seed,
    junctions,
    roads,
    features,
    approachOverrides,
    tramRoadIds: STREETS[0].nodes.slice(0, -1).map((n, i) => seg('kms', n, STREETS[0].nodes[i + 1])),
    busRoadIds: STREETS[1].nodes.slice(0, -1).map((n, i) => seg('son', n, STREETS[1].nodes[i + 1])),
  };
}

function buildFeatures(): Feature[] {
  const f = (
    id: string,
    kind: Feature['kind'],
    roadId: string,
    s: number,
    extra: Partial<Feature> = {},
  ): Feature => ({ id, kind, roadId, s, pos: v2(0, 0), heading: 0, ...extra });
  return [
    f('zebra_wes', 'ZEBRA', seg('wes', node('west', 'wes'), node('herm', 'wes')), 95, { width: 4 }),
    f('zebra_son', 'ZEBRA', seg('son', node('herm', 'son'), node('weich', 'son')), 150, { width: 4 }),
    f('zebra_kms', 'ZEBRA', seg('kms', node('elsen', 'kms'), node('spiel', 'kms')), 85, { width: 4 }),
    f('zebra_elsen', 'ZEBRA', seg('elsen', node('elsen', 'wes'), node('elsen', 'son')), 90, { width: 4 }),
    f('tram_stop_kms', 'TRAM_STOP', seg('kms', node('herm', 'kms'), node('weich', 'kms')), 150, {
      island: false,
      label: 'Hertzbergplatz',
    }),
    f('bus_stop_son', 'BUS_STOP', seg('son', node('pflueg', 'son'), node('elsen', 'son')), 105, {
      island: false,
      label: 'Sonnenallee/Elsenstraße',
    }),
    f('level_crossing', 'LEVEL_CROSSING', 'land_2', 18, { label: 'Bahnübergang' }),
    f('baustelle_wes', 'OBSTACLE', seg('wes', node('weich', 'wes'), node('pflueg', 'wes')), 85, {
      label: 'Baustelle',
    }),
    f('park_parallel', 'PARKING_BAY', seg('ring', node('west', 'ring'), node('herm', 'ring')), 120, {
      label: 'Parklücke',
    }),
    f('park_perpendicular', 'PARKING_SPOT_PERPENDICULAR', 'parkplatz', 55, { label: 'Querparken' }),
  ];
}
