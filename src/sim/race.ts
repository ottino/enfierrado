/**
 * Deterministic race simulation.
 *
 * This is the DEMO's answer to the hardest question in the project: can a
 * race be simulated on a server and produce the same result every time, on
 * every machine? If yes, the economy can be authoritative and the ranking
 * means something.
 *
 * UNITS. Everything in the loop is metric: metres, metres per second,
 * metres per second squared, seconds. Kilometres per hour appear only in
 * the public result. Mixing them was the first bug this file had.
 *
 * Design rules taken from the original game:
 *  - The simulation runs at a fixed 72.8 Hz tick, the rate the original used.
 *    A variable timestep would make results depend on frame rate.
 *  - Every random draw comes from a seeded Rng. No Math.random, no Date.
 *  - Over-rev for 0.55 s blows the engine and ends the race.
 *  - Worn tires blow out at a random point in the race.
 *  - Damage accumulates from sudden speed changes and cuts power.
 *  - A driver's launch is not perfect, so the seed matters: the same car and
 *    the same track give different times on different runs, and the best of
 *    several runs is what counts.
 */

import { Rng } from '../core/rng.js';
import { PART_BY_ID, type Build, type CarDef, type Slot } from '../core/catalog.js';

/** The original's hardware timer rate. */
export const TICK_HZ = 72.8;
export const TICK_DT = 1 / TICK_HZ;

/** Quarter mile in metres. The drag strip distance. */
export const DRAG_DISTANCE_M = 402.336;

/** Seconds in the red zone before the engine lets go. */
export const OVERREV_LIMIT_S = 0.55;

/** Fraction of the race at which a blown tire can let go. */
const BLOWOUT_MIN_FRACTION = 0.15;
const BLOWOUT_MAX_FRACTION = 0.85;

/** Tire condition below which a blowout becomes possible. */
export const TIRE_BLOWOUT_CONDITION = 0.25;

/** How long the launch phase lasts, in seconds. */
const LAUNCH_PHASE_S = 1.2;

/**
 * Base acceleration constant, in m/s^2, for a 280 hp car of 1400 kg with
 * 1.0 grip factor in first gear. Calibrated so a tuned 1963 Corvette runs the
 * quarter mile in the low teens, like the real thing.
 */
const BASE_ACCEL = 3.05;

export type { Build };

export type RaceKind = 'drag' | 'road';

export interface RaceResult {
  /** Wall-clock time of the race in seconds. */
  elapsedS: number;
  /** Distance covered in metres. */
  distanceM: number;
  /** Top speed reached, in km/h. */
  topSpeedKmh: number;
  /** Did the car make it to the end? */
  finished: boolean;
  /** Why the race ended, if it did not finish. */
  failure: 'none' | 'blown_engine' | 'blowout' | 'crashed';
  /** Engine speed at the finish, in rpm. */
  finalRpm: number;
  /** Gear the car was in at the finish. */
  finalGear: number;
  /** Total damage taken, 0..1. */
  damage: number;
  /** Distance at which a tire blew, if it did. */
  blowoutAtM: number | null;
}

/** Derived numbers from a build. */
export interface CarStats {
  hp: number;
  /** Top speed capability in km/h. */
  vmaxKmh: number;
  /** Chassis mass in kg, including wheels and whatever is fitted. */
  mass: number;
  /** Tire grip, 1..5. */
  grip: number;
  /** Number of gears. */
  gears: number;
  /** Engine redline in rpm. */
  redline: number;
  /**
   * True when the fitted gearbox is a manual. The original only risked a
   * blown engine in manual driving mode: an automatic shifts for you, a
   * manual asks the driver to find the shift point and will let go if the
   * revs sit in the red too long.
   */
  manual: boolean;
}

/** Engine redlines by family, in rpm. */
const REDLINE_BY_FAMILY: Record<string, number> = {
  'chevy-stovebolt': 4000,
  'ford-flathead': 4800,
  'ford-yblock': 5600,
  'chevy-sbc': 6400,
  'chrysler-hemi': 6200,
};

/**
 * Compute the stats of a build. Pure function of the build, no state.
 *
 * Horsepower and top speed come from the parts themselves: an engine brings
 * its own power and its own revving limit, and everything else adds to it.
 */
export function computeStats(car: CarDef, build: Build): CarStats {
  let hp = 0;
  let vmaxKmh = 0;
  let extraMass = 0;
  let grip = 1;
  let gears = 3;
  let redline = 5000;
  let manual = false;

  for (const [slot, partId] of Object.entries(build) as [Slot, string | undefined][]) {
    if (!partId) continue;
    const def = PART_BY_ID.get(partId);
    if (!def) continue;

    hp += def.hp ?? 0;
    vmaxKmh += def.vmax ?? 0;

    if (def.kind === 'wheels' && def.mass !== undefined) {
      // Wheels count double: they have to be spun up as well as carried.
      extraMass += def.mass * 2;
    }
    if (def.kind === 'tires' && def.grip !== undefined) {
      grip = def.grip;
    }
    if (def.kind === 'engine' && def.family) {
      redline = REDLINE_BY_FAMILY[def.family] ?? 5000;
      if (def.family === 'chrysler-hemi') gears = 4;
    }
    if (def.kind === 'transmission' && partId === 'trans_close_ratio') {
      gears = 4;
      manual = true;
    }
  }

  return {
    hp,
    vmaxKmh,
    mass: car.mass + extraMass,
    grip,
    gears,
    redline,
    manual,
  };
}

/**
 * Torque multiplication for a gear, relative to first. Low gears pull
 * harder, high gears are for cruising. This is what makes gearing matter.
 */
function torqueMultiplier(gear: number, gears: number): number {
  if (gears <= 1) return 1;
  const ratio = (gears - 1 - gear) / (gears - 1); // 1.0 in first, 0.0 in top
  return 1.0 + 1.2 * ratio;
}

/**
 * Top speed of a gear, in m/s. Gears divide the car's top speed evenly.
 */
function gearTopSpeedMs(gear: number, gears: number, vmaxKmh: number): number {
  const fraction = (gear + 1) / gears;
  return (vmaxKmh * fraction) / 3.6;
}

/** Friction coefficient from tire grip, 1..5. */
function muFromGrip(grip: number): number {
  return 0.75 + 0.12 * (grip - 1);
}

/**
 * Run a race. Pure: same input gives the same output, always.
 */
export function simulateRace(input: SimInput): RaceResult {
  const { car, build, seed, kind } = input;
  const stats = computeStats(car, build);
  const rng = new Rng(seed);

  const targetDistance = kind === 'drag' ? DRAG_DISTANCE_M : 2400;

  // A worn tire can blow out somewhere in the middle of the race. Fresh tires
  // never do, which is what makes tire wear matter.
  const tireCondition = input.tireCondition ?? 1;
  const blowoutAt =
    tireCondition <= TIRE_BLOWOUT_CONDITION && rng.chance(0.35)
      ? targetDistance * rng.range(BLOWOUT_MIN_FRACTION, BLOWOUT_MAX_FRACTION)
      : null;

  // The launch is not perfect. This is why the seed matters and why the best
  // of several runs is what counts.
  const launchFactor = 0.93 + rng.next() * 0.14;

  let distance = 0;
  let elapsed = 0;
  let speed = 0; // m/s
  let rpm = 0;
  let gear = 0;
  let overrevS = 0;
  let damage = 0;
  let topSpeed = 0;
  let failure: RaceResult['failure'] = 'none';
  let blowoutDistance: number | null = null;

  const hpFactor = stats.hp / 280;
  const massFactor = 1400 / stats.mass;
  const tractionMax = muFromGrip(stats.grip) * 9.81; // m/s^2

  while (elapsed < 300) {
    const dt = TICK_DT;
    const gearTop = gearTopSpeedMs(gear, stats.gears, stats.vmaxKmh);

    // Engine speed follows road speed within the gear's band.
    const targetRpm = (speed / Math.max(gearTop, 1)) * stats.redline;
    rpm = Math.min(targetRpm, stats.redline);

    // Power-limited acceleration, reduced by damage.
    const powerAccel =
      BASE_ACCEL *
      hpFactor *
      massFactor *
      torqueMultiplier(gear, stats.gears) *
      (1 - damage * 0.6);

    // The tyres cap what can be put down.
    const launch = elapsed < LAUNCH_PHASE_S ? launchFactor : 1;
    const accel = Math.min(powerAccel, tractionMax) * launch;

    // Shift up when the engine is near the redline.
    if (rpm >= stats.redline * 0.94 && gear < stats.gears - 1) {
      gear++;
    }

    speed += accel * dt;
    const newGearTop = gearTopSpeedMs(gear, stats.gears, stats.vmaxKmh);
    if (speed > newGearTop) speed = newGearTop;
    if (speed < 0) speed = 0;

    // Over-rev: holding a manual box past the limit for 0.55 s lets go. An
    // automatic shifts for you, so it never blows the engine this way.
    if (stats.manual && rpm >= stats.redline * 0.995) {
      overrevS += dt;
      if (overrevS >= OVERREV_LIMIT_S) {
        failure = 'blown_engine';
        break;
      }
    } else {
      overrevS = Math.max(0, overrevS - dt * 0.5);
    }

    // A blown tire pulls hard to one side and scrubs speed.
    if (blowoutAt !== null && distance >= blowoutAt && blowoutDistance === null) {
      blowoutDistance = distance;
      failure = 'blowout';
      speed *= 0.7;
      break;
    }

    distance += speed * dt;
    elapsed += dt;

    if (speed > topSpeed) topSpeed = speed;

    // Damage from hard running on a rough surface.
    if (kind === 'road') {
      const stress = rng.next() < 0.004 ? rng.range(0.01, 0.05) : 0;
      damage = Math.min(1, damage + stress);
      if (damage >= 1) {
        failure = 'crashed';
        break;
      }
    }

    if (distance >= targetDistance) {
      distance = targetDistance;
      failure = 'none';
      break;
    }
  }

  return {
    elapsedS: elapsed,
    distanceM: distance,
    topSpeedKmh: topSpeed * 3.6,
    finished: failure === 'none',
    failure,
    finalRpm: rpm,
    finalGear: gear,
    damage,
    blowoutAtM: blowoutDistance,
  };
}

export interface SimInput {
  car: CarDef;
  build: Build;
  /** Seed for every random draw in the race. */
  seed: number;
  kind: RaceKind;
  /**
   * Condition of the tires, 0..1. Below TIRE_BLOWOUT_CONDITION a blowout
   * becomes possible. Fresh tires never blow out in the demo.
   */
  tireCondition?: number;
}

/**
 * Run the same race many times with different seeds, and report how often it
 * finishes and how fast it usually is. This is what a bot ladder needs.
 */
export function simulateMany(
  input: Omit<SimInput, 'seed'>,
  seeds: number[],
): { results: RaceResult[]; winRate: number; meanTimeS: number } {
  const results = seeds.map((seed) => simulateRace({ ...input, seed }));
  const finished = results.filter((r) => r.finished);
  const meanTimeS =
    finished.length > 0
      ? finished.reduce((a, r) => a + r.elapsedS, 0) / finished.length
      : Number.NaN;
  return {
    results,
    winRate: finished.length / results.length,
    meanTimeS,
  };
}
