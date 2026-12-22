import type { Vec2 } from '../core/math';
import type { JunctionControl, Manoeuvre, PrioritySign, SpeedZone } from '../world/types';

export type SignalState = 'RED' | 'RED_AMBER' | 'AMBER' | 'GREEN' | 'GREEN_ARROW' | 'OFF' | 'FLASHING_AMBER';

export type IndicatorState = 'OFF' | 'LEFT' | 'RIGHT' | 'HAZARD';

export type RoadUserKind = 'CAR' | 'BIKE' | 'TRAM' | 'BUS' | 'PEDESTRIAN' | 'EMERGENCY' | 'TRUCK';

export type Severity = 'GOOD' | 'MINOR' | 'ERROR' | 'SERIOUS';

/** The five columns of the German e-Prüfprotokoll grid (RULES.md §6). */
export type ObservationCategory =
  | 'VERKEHRSBEOBACHTUNG'
  | 'FAHRZEUGPOSITIONIERUNG'
  | 'GESCHWINDIGKEITSANPASSUNG'
  | 'KOMMUNIKATION'
  | 'FAHRZEUGBEDIENUNG';

export type DrivingTask =
  | 'KREUZUNG'
  | 'EINMUENDUNG'
  | 'KREISVERKEHR'
  | 'SPURWECHSEL'
  | 'VORBEIFAHREN'
  | 'UEBERHOLEN'
  | 'EINFAEDELN'
  | 'AUSFAEDELN'
  | 'KURVE'
  | 'FUSSGAENGERUEBERWEG'
  | 'HALTESTELLE'
  | 'BAHNUEBERGANG'
  | 'ANFAHREN'
  | 'ANHALTEN'
  | 'PARKEN'
  | 'UMKEHREN'
  | 'GEFAHRENBREMSUNG'
  | 'ALLGEMEIN';

/** One party in a right-of-way question. */
export interface PriorityParty {
  /** Approach id (= incoming road id) the vehicle arrives on. */
  approachId: string;
  manoeuvre: Manoeuvre;
  signal?: SignalState;
  /** Already circulating in the roundabout. */
  inRoundabout?: boolean;
  /** Blue light and siren (§38). */
  emergency?: boolean;
  /** Arrives from a driveway, car park or living street (§10). */
  fromProperty?: boolean;
  /** Tram on its own tracks. */
  tram?: boolean;
  /** Already waited at the junction for this long (deadlock resolution). */
  waitedSeconds?: number;
}

export interface PriorityJunctionView {
  id: string;
  control: JunctionControl;
  oppositeLeftTurn: 'VOREINANDER' | 'HINTEREINANDER';
  approaches: {
    id: string;
    /** Heading of a driver arriving at the junction on this approach. */
    heading: number;
    sign: PrioritySign;
    bentPriorityTo?: string;
    greenArrowSign?: boolean;
    fromProperty?: boolean;
  }[];
}

export type PriorityVerdict =
  /** A goes first. */
  | 'A'
  /** B goes first. */
  | 'B'
  /** No conflict, or both may proceed (e.g. two left-turners voreinander). */
  | 'EITHER'
  /** Four-way rechts-vor-links tie: resolve by communication. */
  | 'DEADLOCK';

export interface Violation {
  id: string;
  code: ViolationCode;
  severity: Severity;
  category: ObservationCategory;
  task: DrivingTask;
  time: number;
  /** German explanation shown to the learner. */
  message: string;
  /** Legal reference, e.g. "§ 8 Abs. 1 StVO". */
  rule: string;
  pos?: Vec2;
  replayFrom?: number;
  replayTo?: number;
}

export type ViolationCode =
  | 'SPEEDING'
  | 'SPEEDING_SCHRITTGESCHWINDIGKEIT'
  | 'RED_LIGHT'
  | 'AMBER_LIGHT'
  | 'STOP_SIGN_ROLLING'
  | 'GREEN_ARROW_ROLLING'
  | 'RIGHT_OF_WAY'
  | 'RIGHT_BEFORE_LEFT'
  | 'LEFT_TURN_ONCOMING'
  | 'ROUNDABOUT_ENTRY'
  | 'PROPERTY_EXIT'
  | 'NO_SHOULDER_CHECK'
  | 'NO_MIRROR_CHECK'
  | 'INDICATOR_MISSING'
  | 'INDICATOR_LATE'
  | 'INDICATOR_NOT_CANCELLED'
  | 'INDICATOR_WRONG'
  | 'WRONG_LANE_POSITION'
  | 'RECHTSFAHRGEBOT'
  | 'WRONG_WAY'
  | 'ZEBRA_NOT_YIELDED'
  | 'BUS_HAZARD'
  | 'CYCLIST_DISTANCE'
  | 'TRAM_BLOCKED'
  | 'JUNCTION_BLOCKED'
  | 'LEVEL_CROSSING'
  | 'EMERGENCY_VEHICLE'
  | 'RETTUNGSGASSE'
  | 'OVERTAKE_RIGHT'
  | 'OVERTAKE_FORBIDDEN'
  | 'COLLISION'
  | 'INTERVENTION'
  | 'HARSH_BRAKING'
  | 'KERB_CONTACT'
  | 'ENGINE_STALL'
  | 'SEATBELT';

export interface ObservationTimestamps {
  mirrorLeft: number;
  mirrorInterior: number;
  mirrorRight: number;
  shoulderLeft: number;
  shoulderRight: number;
}

export interface ConflictingVehicle {
  id: string;
  kind: RoadUserKind;
  /** Approach the other vehicle uses. */
  approachId: string;
  manoeuvre: Manoeuvre;
  /** Seconds until it reaches the conflict area. */
  timeToConflict: number;
  distance: number;
  speed: number;
  /** Did it have to brake because of us? */
  braking: boolean;
  inRoundabout?: boolean;
  fromProperty?: boolean;
}

export interface JunctionFrame {
  id: string;
  control: JunctionControl;
  approachId: string;
  manoeuvre: Manoeuvre;
  /** Metres to the stop line; negative once the car is past it. */
  distance: number;
  signal: SignalState;
  sign: PrioritySign;
  greenArrowSign: boolean;
  zebra: boolean;
  bikeLaneOnRight: boolean;
  tramTracks: boolean;
  /** Vehicles that have priority over us right now. */
  conflicts: ConflictingVehicle[];
  /** Vehicles still clearing the junction on a crossing path (no fault of ours). */
  occupied?: number;
  /** True while the car is inside the junction box. */
  inside: boolean;
  /** Is the exit blocked, so entering would leave us standing in the junction? */
  exitBlocked: boolean;
  junctionView: PriorityJunctionView;
}

export interface EgoFrame {
  time: number;
  pos: Vec2;
  heading: number;
  /** Forward speed in m/s. */
  speed: number;
  speedKmh: number;
  acceleration: number;
  indicator: IndicatorState;
  zone: SpeedZone;
  speedLimit: number;
  laneId?: string;
  laneKind?: 'CAR' | 'BIKE' | 'TRAM' | 'PARKING';
  /** Signed metres from the lane centre, positive = to the left. */
  lateralOffset: number;
  /** Driving against the legal direction of travel. */
  wrongWay: boolean;
  /** Overtaking on the right outside of permitted cases. */
  overtakingOnRight: boolean;
  /** Driving on a left lane without reason (§ 2 Abs. 2). */
  keepRightViolation?: boolean;
  /** Autobahn with slow or standing traffic and no rescue lane formed (§ 11 Abs. 2). */
  rettungsgasseMissing?: boolean;
  /** Overtaking where it is forbidden (solid line, zebra crossing, unclear spot). */
  overtakeForbidden?: boolean;
  onTramTrack: boolean;
  junction?: JunctionFrame;
  zebraAhead?: {
    /** Crossing id, so one crossing is reported once per pass. */
    id?: string;
    distance: number;
    pedestrianOn: boolean;
    pedestrianWaiting: boolean;
    pedestrianHadToStop: boolean;
    /** ZEBRA = Zeichen 293, TRAM = passengers crossing at a stop without an island. */
    kind?: 'ZEBRA' | 'TRAM';
  };
  stopAhead?: { id?: string; distance: number; kind: 'BUS_HAZARD' | 'TRAM_STOP'; sameDirection: boolean };
  cyclistBeside?: { lateralGap: number; closing: boolean };
  levelCrossing?: { distance: number; closed: boolean };
  /** Somebody on the carriageway ahead, for the hazard warning. */
  hazardAhead?: { distance: number; child: boolean };
  emergency?: { distance: number; behind: boolean; madeWay: boolean };
  collision?: { otherId: string; impactSpeed: number };
  intervention?: boolean;
  observation: ObservationTimestamps;
  /** Set by the sim while a manoeuvre (turn, lane change) is being prepared. */
  pendingManoeuvre?: { kind: 'TURN_LEFT' | 'TURN_RIGHT' | 'LANE_CHANGE_LEFT' | 'LANE_CHANGE_RIGHT' | 'PULL_AWAY'; distance: number };
}
