import type { Vec2 } from '../core/math';

/** StVO signs the game knows. Numbers are the official Zeichen numbers. */
export type SignKind =
  | 'Z205_GIVE_WAY' // Vorfahrt achten
  | 'Z206_STOP' // Halt! Vorfahrt gewähren
  | 'Z301_PRIORITY_AT_JUNCTION' // Vorfahrt (einmalig)
  | 'Z306_PRIORITY_ROAD' // Vorfahrtstraße
  | 'Z102_RIGHT_BEFORE_LEFT' // Kreuzung mit Vorfahrt von rechts
  | 'Z215_ROUNDABOUT' // Kreisverkehr
  | 'Z220_ONE_WAY' // Einbahnstraße
  | 'Z267_NO_ENTRY' // Verbot der Einfahrt
  | 'Z274_SPEED_LIMIT' // Zulässige Höchstgeschwindigkeit
  | 'Z274_1_ZONE30_START' // Beginn einer Tempo-30-Zone
  | 'Z274_2_ZONE30_END'
  | 'Z278_SPEED_LIMIT_END'
  | 'Z310_TOWN_START' // Ortstafel
  | 'Z311_TOWN_END'
  | 'Z325_1_LIVING_STREET_START' // Verkehrsberuhigter Bereich
  | 'Z325_2_LIVING_STREET_END'
  | 'Z244_1_BICYCLE_ROAD'
  | 'Z237_BICYCLE_PATH'
  | 'Z239_FOOTPATH'
  | 'Z240_SHARED_PATH'
  | 'Z293_ZEBRA' // Fußgängerüberweg (Zeichen 350 as a warning sign)
  | 'Z350_ZEBRA_WARNING'
  | 'Z201_ANDREASKREUZ' // Level crossing
  | 'Z151_LEVEL_CROSSING_WARNING'
  | 'Z720_GREEN_ARROW' // Grünpfeil
  | 'Z224_BUS_STOP'
  | 'Z330_AUTOBAHN'
  | 'Z331_KRAFTFAHRSTRASSE'
  | 'Z448_AUTOBAHN_DIRECTION'
  | 'Z138_CYCLISTS_WARNING'
  | 'Z136_CHILDREN_WARNING'
  | 'Z1002_BENT_PRIORITY' // Zusatzzeichen for abknickende Vorfahrt
  | 'Z1026_36_EXCEPT_BUSES'
  | 'Z286_NO_STOPPING'
  | 'Z314_PARKING';

export interface SignInstance {
  kind: SignKind;
  pos: Vec2;
  /** Facing of the sign plate: the heading a driver has when reading it. */
  heading: number;
  /** Numeric payload, e.g. 30 for Zeichen 274, or the bend angle for 1002. */
  value?: number;
  /** Text payload, e.g. "Berlin-Neukölln" for the Ortstafel. */
  text?: string;
  /** Mounted on a traffic-light pole (Grünpfeil) rather than on its own post. */
  onPole?: boolean;
}

export type PrioritySign = 'NONE' | 'PRIORITY' | 'PRIORITY_AT_JUNCTION' | 'GIVE_WAY' | 'STOP';

export type JunctionControl =
  | 'TRAFFIC_LIGHT'
  | 'TRAFFIC_LIGHT_OFF'
  | 'PRIORITY_SIGNED'
  | 'RIGHT_BEFORE_LEFT'
  | 'ROUNDABOUT'
  | 'EXIT_FROM_PROPERTY'
  /** Plain geometry node: a bend or a lane-count change, no conflicting streams. */
  | 'LINK';

export type Manoeuvre = 'LEFT' | 'STRAIGHT' | 'RIGHT' | 'U_TURN';

export type SpeedZone = 'INNERORTS' | 'AUSSERORTS' | 'TEMPO30' | 'LIVING_STREET' | 'BICYCLE_ROAD' | 'AUTOBAHN';

export type BikeLaneSide = 'NONE' | 'RIGHT' | 'BOTH';

/** A street between two junctions. Geometry is a polyline of centre points. */
export interface Road {
  id: string;
  name: string;
  from: string;
  to: string;
  points: Vec2[];
  /** Lanes in the `from -> to` direction. */
  lanesForward: number;
  /** Lanes in the `to -> from` direction. 0 means a one-way street. */
  lanesBackward: number;
  laneWidth: number;
  zone: SpeedZone;
  /** Posted limit (Zeichen 274); null means "use the zone default". */
  speedLimit: number | null;
  bikeLane: BikeLaneSide;
  /** Tram tracks in the middle of the carriageway. */
  tram: boolean;
  /** Parked cars along the right kerb of each direction. */
  parking: boolean;
  sidewalk: boolean;
  /** A driveway / car park exit rather than a public street. */
  property?: boolean;
  /** Signs that apply when entering this road at the given junction. */
  signAt: Record<string, PrioritySign>;
  /** Buildings along this road (rendering + occlusion feel). */
  buildings?: boolean;
}

export interface SignalPhase {
  /** Approach ids (incoming road ids) that are green in this phase. */
  green: string[];
  duration: number;
}

export interface SignalProgram {
  phases: SignalPhase[];
  /** Amber after green, red-amber before green (German lights show Rot-Gelb). */
  amber: number;
  redAmber: number;
  /** Offset into the cycle at t = 0, to desynchronise junctions. */
  offset: number;
}

export interface Approach {
  /** Incoming road id; unique per junction. */
  id: string;
  roadId: string;
  /** The heading a driver has while driving into the junction. */
  heading: number;
  /** Where the carriageway meets the junction. */
  pos: Vec2;
  sign: PrioritySign;
  /** For abknickende Vorfahrt: the approach id the priority road continues into. */
  bentPriorityTo?: string;
  hasBikeLane: boolean;
  /** Zebra crossing across this approach, just before the junction. */
  zebra: boolean;
  /** Zeichen 720 next to the red light, allowing a careful right turn after a full stop. */
  greenArrowSign: boolean;
  /** Entering this approach's road is forbidden (one-way against us / no entry). */
  noEntry: boolean;
  tram: boolean;
  /** Stop line distance measured back from the junction centre. */
  stopLineDistance: number;
  /** Traffic can arrive at the junction from this road. */
  canArrive: boolean;
  /** Traffic can leave the junction into this road. */
  canDepart: boolean;
  /** Road name, for examiner instructions. */
  roadName: string;
  /** Leaving a driveway, car park or living street: yield to everyone (§10). */
  fromProperty: boolean;
  /** Zone of the road this approach comes from. */
  zone: SpeedZone;
}

export interface Junction {
  id: string;
  name?: string;
  pos: Vec2;
  control: JunctionControl;
  radius: number;
  approaches: Approach[];
  oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER';
  signalProgram?: SignalProgram;
  /** Roundabout island radius. */
  islandRadius?: number;
}

export type LaneKind = 'CAR' | 'BIKE' | 'TRAM' | 'PARKING';

export interface Lane {
  id: string;
  roadId: string;
  /** +1 along the road polyline, -1 against it. */
  dir: 1 | -1;
  /** 0 = lane next to the centre line, counting outwards to the kerb. */
  index: number;
  kind: LaneKind;
  /** Signed lateral offset from the road centre line, in travel direction (left positive). */
  offset: number;
  width: number;
  /** Travel-direction ordered polyline, trimmed at both junctions. */
  path: Vec2[];
  length: number;
  fromJunction: string;
  toJunction: string;
  speedLimit: number;
  zone: SpeedZone;
  /** True when the lane is the rightmost car lane of its direction. */
  rightmost: boolean;
  oneWay: boolean;
}

export interface LaneLink {
  id: string;
  junctionId: string;
  fromLane: string;
  toLane: string;
  manoeuvre: Manoeuvre;
  path: Vec2[];
  length: number;
  /** Approach ids, for right-of-way questions. */
  fromApproach: string;
  toApproach: string;
}

export type FeatureKind =
  | 'ZEBRA'
  | 'BUS_STOP'
  | 'TRAM_STOP'
  | 'LEVEL_CROSSING'
  | 'PARKING_BAY'
  | 'PARKING_SPOT_PERPENDICULAR'
  | 'SPEED_CAMERA'
  | 'OBSTACLE';

export interface Feature {
  id: string;
  kind: FeatureKind;
  roadId: string;
  /** Arc length along the road polyline. */
  s: number;
  pos: Vec2;
  heading: number;
  width?: number;
  /** For tram/bus stops: is there a boarding island? Without one, passengers cross the road. */
  island?: boolean;
  label?: string;
}

export interface WorldGraph {
  seed: number;
  junctions: Map<string, Junction>;
  roads: Map<string, Road>;
  lanes: Map<string, Lane>;
  links: Map<string, LaneLink>;
  /** Links leaving a lane. */
  outLinks: Map<string, LaneLink[]>;
  /** Links entering a lane. */
  inLinks: Map<string, LaneLink[]>;
  signs: SignInstance[];
  features: Feature[];
  /** Tram route as an ordered list of lane ids. */
  tramRoute: string[];
  busRoute: string[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const ZONE_DEFAULT_LIMIT: Record<SpeedZone, number> = {
  INNERORTS: 50,
  AUSSERORTS: 100,
  TEMPO30: 30,
  LIVING_STREET: 7,
  BICYCLE_ROAD: 30,
  AUTOBAHN: 130,
};
