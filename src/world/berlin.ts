import { makeRng, samplePolyline } from '../core/math';
import { berlinMapDefinition } from './berlin-def';
import { buildGraph } from './graph';
import { generateSigns } from './signs-generator';
import type { Feature, WorldGraph } from './types';

export interface ParkedCar {
  id: string;
  x: number;
  z: number;
  heading: number;
  colour: number;
  /** A child may run out from behind this car (RULES.md §5). */
  hazard: boolean;
}

export interface BerlinWorld {
  graph: WorldGraph;
  parkedCars: ParkedCar[];
}

/** Fills the feature positions from their road arc length. */
function placeFeatures(graph: WorldGraph): void {
  for (const feature of graph.features) {
    const road = graph.roads.get(feature.roadId);
    if (!road) continue;
    const sample = samplePolyline(road.points, feature.s);
    feature.pos = sample.point;
    feature.heading = Math.atan2(sample.tangent.z, sample.tangent.x);
  }
}

/** Deterministically parks cars along every PARKING lane, leaving gaps and hazards. */
function parkCars(graph: WorldGraph, seed: number): ParkedCar[] {
  const rng = makeRng(seed ^ 0x9e3779b9);
  const colours = [0x2b3a55, 0x7d8491, 0xa63d40, 0x1f2933, 0xe8e8e8, 0x3c6e47, 0x5a5a5a, 0xb8860b];
  const cars: ParkedCar[] = [];
  let index = 0;
  for (const lane of graph.lanes.values()) {
    if (lane.kind !== 'PARKING' || lane.length < 14) continue;
    let s = 4 + rng() * 6;
    while (s < lane.length - 8) {
      const gap = rng();
      if (gap > 0.22) {
        const sample = samplePolyline(lane.path, s);
        cars.push({
          id: `parked_${index++}`,
          x: sample.point.x,
          z: sample.point.z,
          heading: Math.atan2(sample.tangent.z, sample.tangent.x),
          colour: colours[Math.floor(rng() * colours.length)],
          hazard: rng() < 0.08,
        });
        s += 5.4 + rng() * 1.4;
      } else {
        s += 7 + rng() * 9; // Parklücke
      }
    }
  }
  return cars;
}

export function createBerlinWorld(seed: number): BerlinWorld {
  const graph = buildGraph(berlinMapDefinition(seed));
  placeFeatures(graph);
  graph.signs = [...graph.signs, ...generateSigns(graph)];
  return { graph, parkedCars: parkCars(graph, seed) };
}

export function featuresOnRoad(graph: WorldGraph, roadId: string, kind?: Feature['kind']): Feature[] {
  return graph.features.filter((f) => f.roadId === roadId && (kind === undefined || f.kind === kind));
}
