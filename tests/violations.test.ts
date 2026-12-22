import { describe, expect, it } from 'vitest';
import { ViolationDetector } from '../src/rules/violations';
import { gradeSpeeding, requiredCyclistGap, resolveSpeedLimit, stoppingDistance } from '../src/rules/speed';
import type { EgoFrame, JunctionFrame, PriorityJunctionView, ViolationCode } from '../src/rules/types';

const view: PriorityJunctionView = {
  id: 'j',
  control: 'PRIORITY_SIGNED',
  oppositeLeftTurn: 'VOREINANDER',
  approaches: [
    { id: 'w', heading: 0, sign: 'GIVE_WAY' },
    { id: 'n', heading: Math.PI / 2, sign: 'PRIORITY' },
    { id: 'e', heading: Math.PI, sign: 'GIVE_WAY' },
    { id: 's', heading: -Math.PI / 2, sign: 'PRIORITY' },
  ],
};

function frame(time: number, patch: Partial<EgoFrame> = {}): EgoFrame {
  const base: EgoFrame = {
    time,
    pos: { x: 0, z: 0 },
    heading: 0,
    speed: 8,
    speedKmh: 28.8,
    acceleration: 0,
    indicator: 'OFF',
    zone: 'INNERORTS',
    speedLimit: 50,
    lateralOffset: 0,
    wrongWay: false,
    overtakingOnRight: false,
    onTramTrack: false,
    observation: {
      mirrorLeft: -99,
      mirrorInterior: -99,
      mirrorRight: -99,
      shoulderLeft: -99,
      shoulderRight: -99,
    },
  };
  return { ...base, ...patch };
}

function junctionFrame(patch: Partial<JunctionFrame> = {}): JunctionFrame {
  return {
    id: 'j',
    control: 'PRIORITY_SIGNED',
    approachId: 'w',
    manoeuvre: 'RIGHT',
    distance: 40,
    signal: 'OFF',
    sign: 'GIVE_WAY',
    greenArrowSign: false,
    zebra: false,
    bikeLaneOnRight: true,
    tramTracks: false,
    conflicts: [],
    inside: false,
    exitBlocked: false,
    junctionView: view,
    ...patch,
  };
}

/** Drives towards a junction from 60 m to 10 m past it, one frame every 0.5 s. */
function approach(
  detector: ViolationDetector,
  junction: Partial<JunctionFrame>,
  framePatch: (distance: number, time: number) => Partial<EgoFrame> = () => ({}),
): ViolationCode[] {
  const codes: ViolationCode[] = [];
  let time = 10;
  for (let distance = 60; distance >= -12; distance -= 4) {
    const patch = framePatch(distance, time);
    const f = frame(time, {
      ...patch,
      junction: junctionFrame({ ...junction, distance, ...(patch.junction ?? {}) }),
    });
    for (const v of detector.update(f)) codes.push(v.code);
    time += 0.5;
  }
  return codes;
}

describe('speed rules', () => {
  it('resolves limits from the zone and the posted sign', () => {
    expect(resolveSpeedLimit({ zone: 'INNERORTS' })).toBe(50);
    expect(resolveSpeedLimit({ zone: 'AUSSERORTS' })).toBe(100);
    expect(resolveSpeedLimit({ zone: 'TEMPO30' })).toBe(30);
    expect(resolveSpeedLimit({ zone: 'LIVING_STREET' })).toBe(7);
    expect(resolveSpeedLimit({ zone: 'INNERORTS', posted: 30 })).toBe(30);
  });

  it('grades speeding with the thresholds from the spec', () => {
    expect(gradeSpeeding(50, 50, 'INNERORTS')).toBe(null);
    expect(gradeSpeeding(54, 50, 'INNERORTS')).toBe('MINOR');
    expect(gradeSpeeding(60, 50, 'INNERORTS')).toBe('ERROR');
    expect(gradeSpeeding(70, 50, 'INNERORTS')).toBe('SERIOUS');
    expect(gradeSpeeding(50, 30, 'TEMPO30')).toBe('SERIOUS');
    expect(gradeSpeeding(118, 100, 'AUSSERORTS')).toBe('ERROR');
    expect(gradeSpeeding(140, 130, 'AUTOBAHN')).toBe(null);
    expect(gradeSpeeding(20, 7, 'LIVING_STREET')).toBe('SERIOUS');
    expect(gradeSpeeding(11, 7, 'LIVING_STREET')).toBe('ERROR');
  });

  it('knows the cyclist overtaking distances (§ 5 Abs. 4)', () => {
    expect(requiredCyclistGap('INNERORTS')).toBe(1.5);
    expect(requiredCyclistGap('AUSSERORTS')).toBe(2);
  });

  it('uses the German stopping-distance rule of thumb', () => {
    expect(stoppingDistance(50)).toBeCloseTo(40, 5);
    expect(stoppingDistance(50, true)).toBeCloseTo(27.5, 5);
  });
});

describe('ViolationDetector', () => {
  it('reports a red light as a serious error', () => {
    const codes = approach(new ViolationDetector(), { signal: 'RED', manoeuvre: 'STRAIGHT', control: 'TRAFFIC_LIGHT' });
    expect(codes).toContain('RED_LIGHT');
  });

  it('accepts a careful right turn on the Grünpfeil after a full stop', () => {
    const codes = approach(
      new ViolationDetector(),
      { signal: 'RED', manoeuvre: 'RIGHT', control: 'TRAFFIC_LIGHT', greenArrowSign: true },
      (d, t) => ({
        speed: d < 10 && d > 2 ? 0 : 6,
        indicator: 'RIGHT',
        observation: { mirrorLeft: t, mirrorInterior: t, mirrorRight: t, shoulderLeft: t, shoulderRight: t },
      }),
    );
    expect(codes).not.toContain('RED_LIGHT');
    expect(codes).not.toContain('GREEN_ARROW_ROLLING');
  });

  it('reports rolling through a Grünpfeil', () => {
    const codes = approach(
      new ViolationDetector(),
      { signal: 'RED', manoeuvre: 'RIGHT', control: 'TRAFFIC_LIGHT', greenArrowSign: true },
      () => ({ speed: 5, indicator: 'RIGHT' }),
    );
    expect(codes).toContain('GREEN_ARROW_ROLLING');
    expect(codes).not.toContain('RED_LIGHT');
  });

  it('reports rolling through a stop sign', () => {
    const codes = approach(new ViolationDetector(), { sign: 'STOP', manoeuvre: 'STRAIGHT' }, () => ({ speed: 4 }));
    expect(codes).toContain('STOP_SIGN_ROLLING');
  });

  it('accepts a proper stop at a stop sign', () => {
    const codes = approach(new ViolationDetector(), { sign: 'STOP', manoeuvre: 'STRAIGHT' }, (d) => ({
      speed: d < 8 && d > 0 ? 0.1 : 5,
    }));
    expect(codes).not.toContain('STOP_SIGN_ROLLING');
  });

  it('requires the indicator and the shoulder check when turning right', () => {
    const codes = approach(new ViolationDetector(), { manoeuvre: 'RIGHT' });
    expect(codes).toContain('INDICATOR_MISSING');
    expect(codes).toContain('NO_SHOULDER_CHECK');
    expect(codes).toContain('NO_MIRROR_CHECK');
  });

  it('passes a textbook right turn without complaints', () => {
    const detector = new ViolationDetector();
    const codes = approach(detector, { manoeuvre: 'RIGHT' }, (d, t) => ({
      indicator: 'RIGHT',
      speed: d > 10 ? 7 : 3,
      lateralOffset: -0.2,
      observation: {
        mirrorLeft: t - 1,
        mirrorInterior: t - 1,
        mirrorRight: t - 1,
        shoulderLeft: t - 1,
        shoulderRight: t - 1,
      },
    }));
    expect(codes).toEqual([]);
    expect(detector.takeGoodEvents().length).toBeGreaterThan(0);
  });

  it('reports a late indicator', () => {
    const codes = approach(new ViolationDetector(), { manoeuvre: 'LEFT' }, (d, t) => ({
      indicator: d < 6 ? 'LEFT' : 'OFF',
      observation: { mirrorLeft: t, mirrorInterior: t, mirrorRight: t, shoulderLeft: t, shoulderRight: t },
    }));
    expect(codes).toContain('INDICATOR_LATE');
  });

  it('reports the wrong position for a left turn', () => {
    const codes = approach(new ViolationDetector(), { manoeuvre: 'LEFT' }, (_d, t) => ({
      indicator: 'LEFT',
      lateralOffset: -1.4,
      observation: { mirrorLeft: t, mirrorInterior: t, mirrorRight: t, shoulderLeft: t, shoulderRight: t },
    }));
    expect(codes).toContain('WRONG_LANE_POSITION');
  });

  it('reports ignoring right of way when a priority vehicle has to brake', () => {
    const codes = approach(
      new ViolationDetector(),
      {
        manoeuvre: 'STRAIGHT',
        conflicts: [
          {
            id: 'ai1',
            kind: 'CAR',
            approachId: 'n',
            manoeuvre: 'STRAIGHT',
            timeToConflict: 1.2,
            distance: 14,
            speed: 11,
            braking: true,
          },
        ],
      },
    );
    expect(codes).toContain('RIGHT_OF_WAY');
  });

  it('calls it rechts vor links at an unsignalled junction', () => {
    const rvlView: PriorityJunctionView = { ...view, control: 'RIGHT_BEFORE_LEFT' };
    const codes = approach(new ViolationDetector(), {
      control: 'RIGHT_BEFORE_LEFT',
      sign: 'NONE',
      junctionView: rvlView,
      manoeuvre: 'STRAIGHT',
      conflicts: [
        {
          id: 'ai2',
          kind: 'CAR',
          approachId: 's',
          manoeuvre: 'STRAIGHT',
          timeToConflict: 1.5,
          distance: 12,
          speed: 8,
          braking: false,
        },
      ],
    });
    expect(codes).toContain('RIGHT_BEFORE_LEFT');
  });

  it('reports entering a roundabout in front of circulating traffic', () => {
    const roundaboutView: PriorityJunctionView = { ...view, control: 'ROUNDABOUT' };
    const codes = approach(new ViolationDetector(), {
      control: 'ROUNDABOUT',
      junctionView: roundaboutView,
      manoeuvre: 'STRAIGHT',
      conflicts: [
        {
          id: 'ai3',
          kind: 'CAR',
          approachId: 'n',
          manoeuvre: 'STRAIGHT',
          timeToConflict: 1,
          distance: 9,
          speed: 7,
          braking: true,
          inRoundabout: true,
        },
      ],
    });
    expect(codes).toContain('ROUNDABOUT_ENTRY');
  });

  it('grades speeding once per episode and escalates with the severity', () => {
    const detector = new ViolationDetector();
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      for (const v of detector.update(frame(10 + i, { speedKmh: 56, speed: 15.5 }))) codes.push(v.severity);
    }
    for (let i = 0; i < 4; i++) {
      for (const v of detector.update(frame(20 + i, { speedKmh: 72, speed: 20 }))) codes.push(v.severity);
    }
    expect(codes).toEqual(['ERROR', 'SERIOUS']);
  });

  it('insists on Schrittgeschwindigkeit in a verkehrsberuhigter Bereich', () => {
    const detector = new ViolationDetector();
    const found = detector.update(frame(5, { zone: 'LIVING_STREET', speedLimit: 7, speedKmh: 25, speed: 7 }));
    expect(found[0]?.code).toBe('SPEEDING_SCHRITTGESCHWINDIGKEIT');
    expect(found[0]?.severity).toBe('SERIOUS');
  });

  it('reports not letting a pedestrian cross at a zebra crossing', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let i = 0; i < 8; i++) {
      const f = frame(10 + i * 0.5, {
        pos: { x: i, z: 0 },
        zebraAhead: { distance: 8 - i * 2, pedestrianOn: true, pedestrianWaiting: true, pedestrianHadToStop: true },
      });
      for (const v of detector.update(f)) codes.push(v.code);
    }
    expect(codes).toContain('ZEBRA_NOT_YIELDED');
  });

  it('requires walking pace past a bus with hazard lights', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let i = 0; i < 8; i++) {
      const f = frame(10 + i * 0.5, {
        pos: { x: i * 4, z: 0 },
        speedKmh: 30,
        stopAhead: { distance: 8 - i * 2, kind: 'BUS_HAZARD', sameDirection: true },
      });
      for (const v of detector.update(f)) codes.push(v.code);
    }
    expect(codes).toContain('BUS_HAZARD');
  });

  it('reports too little space when passing a cyclist', () => {
    const detector = new ViolationDetector();
    const found = detector.update(frame(5, { cyclistBeside: { lateralGap: 0.9, closing: true } }));
    expect(found[0]?.code).toBe('CYCLIST_DISTANCE');
    expect(found[0]?.severity).toBe('ERROR');
  });

  it('reports driving into a one-way street the wrong way', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let i = 0; i < 6; i++) for (const v of detector.update(frame(10 + i * 0.5, { wrongWay: true }))) codes.push(v.code);
    expect(codes).toEqual(['WRONG_WAY']);
  });

  it('requires mirror and shoulder check for a lane change', () => {
    const detector = new ViolationDetector();
    const found = detector.update(
      frame(12, { pendingManoeuvre: { kind: 'LANE_CHANGE_LEFT', distance: 0 }, indicator: 'OFF' }),
    );
    const codes = found.map((v) => v.code);
    expect(codes).toContain('INDICATOR_MISSING');
    expect(codes).toContain('NO_MIRROR_CHECK');
    expect(codes).toContain('NO_SHOULDER_CHECK');
  });

  it('accepts a correctly prepared lane change', () => {
    const detector = new ViolationDetector();
    const found = detector.update(
      frame(12, {
        pendingManoeuvre: { kind: 'LANE_CHANGE_LEFT', distance: 0 },
        indicator: 'LEFT',
        observation: { mirrorLeft: 11, mirrorInterior: 10.5, mirrorRight: -99, shoulderLeft: 11.5, shoulderRight: -99 },
      }),
    );
    expect(found).toEqual([]);
  });

  it('reports a collision and an instructor intervention as serious', () => {
    const detector = new ViolationDetector();
    const collision = detector.update(frame(5, { collision: { otherId: 'ai', impactSpeed: 6 } }));
    expect(collision[0]?.severity).toBe('SERIOUS');
    const intervention = new ViolationDetector().update(frame(5, { intervention: true }));
    expect(intervention[0]?.code).toBe('INTERVENTION');
  });

  it('reports crossing a closed level crossing', () => {
    const detector = new ViolationDetector();
    const found = detector.update(frame(5, { levelCrossing: { distance: 0.2, closed: true } }));
    expect(found[0]?.code).toBe('LEVEL_CROSSING');
    expect(found[0]?.rule).toContain('§ 19');
  });

  it('reports not making way for an emergency vehicle', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let i = 0; i < 20; i++) {
      const f = frame(10 + i * 0.5, { emergency: { distance: 30, behind: true, madeWay: false } });
      for (const v of detector.update(f)) codes.push(v.code);
    }
    expect(codes).toContain('EMERGENCY_VEHICLE');
  });

  it('nags about an indicator left running', () => {
    const detector = new ViolationDetector();
    const codes: ViolationCode[] = [];
    for (let i = 0; i < 30; i++) for (const v of detector.update(frame(10 + i * 0.5, { indicator: 'LEFT' }))) codes.push(v.code);
    expect(codes).toContain('INDICATOR_NOT_CANCELLED');
  });

  it('every violation carries a German explanation and a rule reference', () => {
    const detector = new ViolationDetector();
    const found = [
      ...detector.update(frame(5, { speedKmh: 70, speed: 19 })),
      ...detector.update(frame(6, { wrongWay: true })),
      ...detector.update(frame(8, { wrongWay: true })),
    ];
    expect(found.length).toBeGreaterThan(0);
    for (const v of found) {
      expect(v.message.length).toBeGreaterThan(10);
      expect(v.rule).toMatch(/§/);
    }
  });
});
