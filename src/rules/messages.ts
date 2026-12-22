import type { ObservationCategory, Severity, ViolationCode } from './types';

export interface MessageSpec {
  rule: string;
  message: string;
  category: ObservationCategory;
  severity: Severity;
}

/** German explanations with the StVO reference, as shown in the exam protocol. */
export const MESSAGES: Record<ViolationCode, MessageSpec> = {
  SPEEDING: {
    rule: '§ 3 StVO',
    message: 'Zu schnell für die zulässige Höchstgeschwindigkeit.',
    category: 'GESCHWINDIGKEITSANPASSUNG',
    severity: 'ERROR',
  },
  SPEEDING_SCHRITTGESCHWINDIGKEIT: {
    rule: '§ 42 StVO, Zeichen 325.1',
    message: 'Im verkehrsberuhigten Bereich gilt Schrittgeschwindigkeit (max. 7 km/h).',
    category: 'GESCHWINDIGKEITSANPASSUNG',
    severity: 'ERROR',
  },
  RED_LIGHT: {
    rule: '§ 37 Abs. 2 StVO',
    message: 'Bei Rot über die Haltlinie gefahren.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  AMBER_LIGHT: {
    rule: '§ 37 Abs. 2 StVO',
    message: 'Bei Gelb weitergefahren, obwohl ein Anhalten gefahrlos möglich war.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'ERROR',
  },
  STOP_SIGN_ROLLING: {
    rule: '§ 8 Abs. 2 StVO, Zeichen 206',
    message: 'Am Stoppschild nicht vollständig angehalten.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'SERIOUS',
  },
  GREEN_ARROW_ROLLING: {
    rule: '§ 37 Abs. 2 Nr. 1 StVO, Zeichen 720',
    message: 'Grünpfeil: vor dem Rechtsabbiegen ist ein vollständiger Halt an der Haltlinie Pflicht.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  RIGHT_OF_WAY: {
    rule: '§ 8 Abs. 1 StVO',
    message: 'Vorfahrt missachtet.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  RIGHT_BEFORE_LEFT: {
    rule: '§ 8 Abs. 1 Satz 1 StVO',
    message: 'Rechts vor links missachtet: das Fahrzeug von rechts hat Vorfahrt, auch wenn es später kommt.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  LEFT_TURN_ONCOMING: {
    rule: '§ 9 Abs. 3 StVO',
    message: 'Beim Linksabbiegen den Gegenverkehr nicht durchgelassen.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  ROUNDABOUT_ENTRY: {
    rule: '§ 8 Abs. 1a StVO, Zeichen 215',
    message: 'In den Kreisverkehr eingefahren, obwohl der Verkehr im Kreis Vorfahrt hat.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  PROPERTY_EXIT: {
    rule: '§ 10 StVO',
    message: 'Beim Einfahren vom Grundstück/Parkplatz muss jede Gefährdung ausgeschlossen sein.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  NO_SHOULDER_CHECK: {
    rule: '§ 9 Abs. 1 StVO (doppelte Rückschaupflicht)',
    message: 'Schulterblick vor dem Abbiegen bzw. Spurwechsel fehlt.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'ERROR',
  },
  NO_MIRROR_CHECK: {
    rule: '§ 9 Abs. 1 StVO',
    message: 'Spiegelkontrolle vor dem Manöver fehlt.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'ERROR',
  },
  INDICATOR_MISSING: {
    rule: '§ 9 Abs. 1 Satz 1 StVO',
    message: 'Fahrtrichtungsänderung nicht angezeigt (Blinker fehlt).',
    category: 'KOMMUNIKATION',
    severity: 'ERROR',
  },
  INDICATOR_LATE: {
    rule: '§ 9 Abs. 1 Satz 1 StVO',
    message: 'Zu spät geblinkt: rechtzeitig und deutlich ankündigen.',
    category: 'KOMMUNIKATION',
    severity: 'ERROR',
  },
  INDICATOR_NOT_CANCELLED: {
    rule: '§ 9 Abs. 1 StVO',
    message: 'Blinker nach dem Abbiegen nicht ausgeschaltet.',
    category: 'KOMMUNIKATION',
    severity: 'MINOR',
  },
  INDICATOR_WRONG: {
    rule: '§ 9 Abs. 1 StVO',
    message: 'Falsche Fahrtrichtung angezeigt.',
    category: 'KOMMUNIKATION',
    severity: 'ERROR',
  },
  WRONG_LANE_POSITION: {
    rule: '§ 9 Abs. 1 Satz 2 StVO',
    message: 'Falsch eingeordnet: rechts abbiegen möglichst weit rechts, links abbiegen zur Mitte hin.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'ERROR',
  },
  RECHTSFAHRGEBOT: {
    rule: '§ 2 Abs. 2 StVO',
    message: 'Rechtsfahrgebot missachtet: möglichst weit rechts fahren.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'ERROR',
  },
  WRONG_WAY: {
    rule: '§ 2 Abs. 1 StVO, Zeichen 220/267',
    message: 'Verbotswidrig in eine Einbahnstraße eingefahren bzw. gegen die Fahrtrichtung gefahren.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'SERIOUS',
  },
  ZEBRA_NOT_YIELDED: {
    rule: '§ 26 Abs. 1 StVO',
    message: 'Am Fußgängerüberweg den Fußgängern keinen Vorrang gegeben.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  BUS_HAZARD: {
    rule: '§ 20 Abs. 4 StVO',
    message: 'An einem Bus mit Warnblinklicht an der Haltestelle darf nur mit Schrittgeschwindigkeit vorbeigefahren werden.',
    category: 'GESCHWINDIGKEITSANPASSUNG',
    severity: 'ERROR',
  },
  CYCLIST_DISTANCE: {
    rule: '§ 5 Abs. 4 StVO',
    message: 'Zu geringer Seitenabstand zum Radfahrer (innerorts mindestens 1,5 m).',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'ERROR',
  },
  TRAM_BLOCKED: {
    rule: '§ 2 Abs. 3, § 11 StVO',
    message: 'Schienen blockiert: Gleisbereich freihalten.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'ERROR',
  },
  JUNCTION_BLOCKED: {
    rule: '§ 11 Abs. 1 StVO',
    message: 'In die Kreuzung eingefahren, obwohl dahinter kein Platz war.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'ERROR',
  },
  LEVEL_CROSSING: {
    rule: '§ 19 StVO, Zeichen 201',
    message: 'Bahnübergang bei Rotlicht/geschlossener Schranke überfahren.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  EMERGENCY_VEHICLE: {
    rule: '§ 38 Abs. 1 StVO',
    message: 'Einsatzfahrzeug mit Blaulicht und Einsatzhorn keinen Platz gemacht.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  RETTUNGSGASSE: {
    rule: '§ 11 Abs. 2 StVO',
    message: 'Keine Rettungsgasse gebildet.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'SERIOUS',
  },
  OVERTAKE_RIGHT: {
    rule: '§ 5 Abs. 1 StVO',
    message: 'Rechts überholt.',
    category: 'FAHRZEUGPOSITIONIERUNG',
    severity: 'ERROR',
  },
  OVERTAKE_FORBIDDEN: {
    rule: '§ 5 Abs. 2, § 26 StVO',
    message: 'An unklarer Stelle bzw. am Fußgängerüberweg überholt.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  COLLISION: {
    rule: '§ 1 Abs. 2 StVO',
    message: 'Zusammenstoß.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'SERIOUS',
  },
  INTERVENTION: {
    rule: '§ 1 Abs. 2 StVO',
    message: 'Eingriff des Fahrlehrers war nötig.',
    category: 'VERKEHRSBEOBACHTUNG',
    severity: 'SERIOUS',
  },
  HARSH_BRAKING: {
    rule: '§ 4 Abs. 1 StVO',
    message: 'Unnötig starkes Bremsen: vorausschauender fahren.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'MINOR',
  },
  KERB_CONTACT: {
    rule: '§ 1 Abs. 2 StVO',
    message: 'Bordstein berührt.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'MINOR',
  },
  ENGINE_STALL: {
    rule: 'FeV Anlage 7',
    message: 'Fahrzeug abgewürgt.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'MINOR',
  },
  SEATBELT: {
    rule: '§ 21a StVO',
    message: 'Sicherheitsgurt nicht angelegt.',
    category: 'FAHRZEUGBEDIENUNG',
    severity: 'ERROR',
  },
};

export const GOOD_MESSAGES = {
  JUNCTION_CLEAN: 'Kreuzung sauber gefahren: Blinker, Schulterblick und Vorfahrt stimmten.',
  SMOOTH_STOP: 'Weich und vorausschauend angehalten.',
  ZEBRA_YIELD: 'Fußgänger am Überweg vorbildlich durchgelassen.',
  ROUNDABOUT_CLEAN: 'Kreisverkehr korrekt gefahren: Vorfahrt beachtet, am Ausgang geblinkt.',
};
