import type { Gear } from './car';

export const IDLE_RPM = 800;
export const MAX_RPM = 6000;

/**
 * Road speed in km/h per 1000 rpm for each gear of the simulated automatic gearbox
 * (typical small petrol car: 1st gear ~8 km/h, 6th gear ~45 km/h per 1000 rpm).
 */
const KMH_PER_1000_RPM = [8, 14, 21, 28, 36, 45];

/**
 * Engine speed for the sound only. The car model has no gearbox, so this picks the
 * gear an automatic would use: it shifts up at 2000 rpm when cruising and holds
 * the gear up to 3800 rpm under full throttle. Pure and stateless.
 */
export function engineRpm(speedMs: number, throttle: number, gear: Gear): number {
  const load = Math.min(1, Math.max(0, throttle));
  if (gear === 'P' || gear === 'N') return IDLE_RPM + (MAX_RPM - 2500 - IDLE_RPM) * load;
  const kmh = Math.abs(speedMs) * 3.6;
  const shiftAt = 2000 + 1800 * load;
  const ratios = gear === 'R' ? KMH_PER_1000_RPM.slice(0, 1) : KMH_PER_1000_RPM;
  let rpm = (kmh / ratios[ratios.length - 1]) * 1000;
  for (const kmhPer1000 of ratios) {
    const candidate = (kmh / kmhPer1000) * 1000;
    if (candidate <= shiftAt) {
      rpm = candidate;
      break;
    }
  }
  // Pulling away: the torque converter lets the engine rev above road speed.
  const slip = IDLE_RPM + 1400 * load;
  return Math.min(MAX_RPM, Math.max(rpm, kmh < 15 ? slip : IDLE_RPM));
}
