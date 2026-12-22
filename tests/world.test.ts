import { describe, expect, it } from 'vitest';
import { createBerlinWorld } from '../src/world/berlin';
import type { Lane } from '../src/world/types';

const world = createBerlinWorld(20260101);
const graph = world.graph;

describe('Berlin world graph', () => {
  it('builds roads, lanes and links', () => {
    expect(graph.roads.size).toBeGreaterThan(40);
    expect(graph.lanes.size).toBeGreaterThan(100);
    expect(graph.links.size).toBeGreaterThan(100);
  });

  it('is deterministic for a given seed', () => {
    const again = createBerlinWorld(20260101);
    expect(again.graph.lanes.size).toBe(graph.lanes.size);
    expect(again.graph.links.size).toBe(graph.links.size);
    expect(again.parkedCars.length).toBe(world.parkedCars.length);
    expect(again.parkedCars[5]?.x).toBeCloseTo(world.parkedCars[5]?.x ?? 0, 6);
  });

  it('gives every junction a valid control type', () => {
    const valid = new Set([
      'TRAFFIC_LIGHT',
      'TRAFFIC_LIGHT_OFF',
      'PRIORITY_SIGNED',
      'RIGHT_BEFORE_LEFT',
      'ROUNDABOUT',
      'EXIT_FROM_PROPERTY',
      'LINK',
    ]);
    for (const j of graph.junctions.values()) expect(valid.has(j.control)).toBe(true);
  });

  it('signs every approach of a PRIORITY_SIGNED junction', () => {
    for (const j of graph.junctions.values()) {
      if (j.control !== 'PRIORITY_SIGNED') continue;
      for (const a of j.approaches) {
        if (!a.canArrive || a.fromProperty) continue;
        expect(a.sign, `${j.id} / ${a.roadId}`).not.toBe('NONE');
      }
    }
  });

  it('has exactly one priority pair at the bent-priority junction', () => {
    const bent = [...graph.junctions.values()].filter((j) => j.approaches.some((a) => a.bentPriorityTo));
    expect(bent.length).toBe(1);
    const priority = bent[0].approaches.filter((a) => a.sign === 'PRIORITY');
    expect(priority.length).toBe(2);
  });

  it('keeps traffic-light junctions and a fallback for lights that are off', () => {
    const lights = [...graph.junctions.values()].filter((j) => j.control === 'TRAFFIC_LIGHT');
    expect(lights.length).toBeGreaterThanOrEqual(2);
    for (const j of lights) expect(j.signalProgram?.phases.length).toBeGreaterThanOrEqual(2);
    const off = [...graph.junctions.values()].filter((j) => j.control === 'TRAFFIC_LIGHT_OFF');
    for (const j of off) {
      expect(j.approaches.some((a) => a.sign === 'PRIORITY')).toBe(true);
      expect(j.approaches.some((a) => a.sign === 'GIVE_WAY' || a.sign === 'STOP')).toBe(true);
    }
  });

  it('has a Grünpfeil, a roundabout, a living street and a one-way street', () => {
    expect([...graph.junctions.values()].some((j) => j.approaches.some((a) => a.greenArrowSign))).toBe(true);
    expect([...graph.junctions.values()].some((j) => j.control === 'ROUNDABOUT')).toBe(true);
    expect([...graph.lanes.values()].some((l) => l.zone === 'LIVING_STREET')).toBe(true);
    expect([...graph.lanes.values()].some((l: Lane) => l.oneWay && l.zone === 'TEMPO30')).toBe(true);
  });

  it('connects every car lane to a successor unless it ends at a dead end', () => {
    const deadEnds: string[] = [];
    for (const lane of graph.lanes.values()) {
      if (lane.kind !== 'CAR') continue;
      const out = graph.outLinks.get(lane.id) ?? [];
      if (out.length === 0) deadEnds.push(lane.id);
    }
    // Only the Autobahn tail and the map edges may be dead ends.
    expect(deadEnds.length).toBeLessThan(12);
  });

  it('places signs for zones and junctions', () => {
    const kinds = new Set(graph.signs.map((s) => s.kind));
    for (const expected of [
      'Z205_GIVE_WAY',
      'Z206_STOP',
      'Z306_PRIORITY_ROAD',
      'Z274_1_ZONE30_START',
      'Z325_1_LIVING_STREET_START',
      'Z215_ROUNDABOUT',
      'Z220_ONE_WAY',
      'Z267_NO_ENTRY',
      'Z720_GREEN_ARROW',
      'Z350_ZEBRA_WARNING',
      'Z201_ANDREASKREUZ',
      'Z311_TOWN_END',
      'Z310_TOWN_START',
    ]) {
      expect(kinds.has(expected as never), expected).toBe(true);
    }
  });
});
