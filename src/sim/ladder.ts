/**
 * Bot ladder.
 *
 * A ladder is a list of opponents in order. Beating the newest one brings
 * the next. Each rung has a car, a build, and driver multipliers for
 * acceleration, top speed and shift time.
 *
 * Bots are deterministic given their rung's seed. In the original, the ladder
 * was fixed per game; here each rung has its own seed so the same bot always
 * drives the same way.
 */

import { hashSeed, Rng } from '../core/rng.js';
import {
  car as carDef,
  stockBuildOf,
  type Build,
  type CarDef,
  type Slot,
} from '../core/catalog.js';
import { simulateRace, type RaceResult, type SimInput } from './race.js';

export interface LadderRung {
  index: number;
  name: string;
  carId: string;
  build: Build;
  /** Multiplier on the bot's acceleration. */
  accelScale: number;
  /** Multiplier on the bot's top speed. */
  vmaxScale: number;
  /** Seed for this bot's race. */
  seed: number;
}

export interface Ladder {
  rungs: LadderRung[];
  /** Index of the highest rung the player has beaten. */
  beaten: number;
}

/** A ladder rung's name, in the spirit of the original's racers. */
const NAMES = [
  'Big Mike',
  'Rusty',
  'Sal',
  'Duke',
  'Junior',
  'The Kid',
  'Red',
  'Chainsaw',
  'Moonbeam',
  'The King',
];

function buildFor(rung: number): { carId: string; build: Build } {
  // A simple ladder: cheap flat rod first, progressively better cars.
  //
  // The first rung has to be beatable by a stock entry car. If it is not, a
  // new player can never win, can never earn, and can never upgrade: the
  // economy deadlocks on its first rung. The original had the same property
  // in practice, and it is the single most important rule in the ladder.
  const plan = [
    { carId: 'car_master_1938', parts: [] as string[] },
    { carId: 'car_master_1938', parts: ['tires_radial'] },
    { carId: 'car_coupe_1932', parts: ['tires_radial'] },
    { carId: 'car_coupe_1932', parts: ['tires_radial', 'heads_finned'] },
    {
      carId: 'car_fairlane_1957',
      parts: ['tires_radial', 'heads_finned'],
    },
    {
      carId: 'car_fairlane_1957',
      parts: ['tires_radial', 'heads_finned', 'carb_4b'],
    },
    {
      carId: 'car_corvette_1956',
      parts: ['tires_radial', 'heads_finned', 'carb_4b'],
    },
    {
      carId: 'car_corvette_1956',
      parts: ['tires_radial', 'heads_finned', 'carb_4b', 'exhaust_headers'],
    },
    {
      carId: 'car_corvette_1960',
      parts: [
        'tires_slick',
        'heads_finned',
        'carb_4b',
        'exhaust_headers',
        'cam_race',
      ],
    },
    {
      carId: 'car_corvette_1960',
      parts: [
        'tires_slick',
        'heads_finned',
        'carb_tri',
        'exhaust_headers',
        'cam_race',
        'rear_411',
        'wheels_mag',
      ],
    },
  ];

  const p = plan[Math.min(rung, plan.length - 1)] ?? plan[0];
  if (!p) throw new Error('ladder plan is empty');
  const build: Build = {};
  // The stock build first, then the upgrades.
  const stock = stockBuildFor(p.carId);
  Object.assign(build, stock);
  for (const partId of p.parts) {
    const slot = slotOf(partId);
    if (slot) build[slot] = partId;
  }
  return { carId: p.carId, build };
}

/**
 * The stock build of a car.
 *
 * This reads the catalog directly rather than keeping a second copy of the
 * engine list. A second copy is how the Master Deluxe ended up with no
 * engine at all, and a bot with no engine never finishes a race.
 */
function stockBuildFor(carId: string): Build {
  return { ...stockBuildOf(carDef(carId)) } as Build;
}

const SLOT_BY_PART: Record<string, Slot | undefined> = {
  tires_radial: 'tires',
  tires_slick: 'tires',
  heads_finned: 'heads',
  carb_4b: 'carb',
  carb_tri: 'carb',
  exhaust_headers: 'exhaust',
  cam_race: 'camshaft',
  rear_411: 'rear_end',
  wheels_mag: 'wheels',
  intake_blower: 'intake',
  muffler_glasspack: 'muffler',
  dist_msd: 'distributor',
};

function slotOf(partId: string): Slot | undefined {
  return SLOT_BY_PART[partId];
}

/** Build a ladder with the given number of rungs. */
export function makeLadder(rungCount: number, seed = 1): Ladder {
  const rungs: LadderRung[] = [];
  for (let i = 0; i < rungCount; i++) {
    const { carId, build } = buildFor(i);
    const name = NAMES[i % NAMES.length] ?? `Racer ${i}`;
    rungs.push({
      index: i,
      name,
      carId,
      build,
      // Better bots post better times, so the multipliers shrink as you climb.
      // The first rung is deliberately slower than a stock entry car, so a
      // brand new player can win it on their first race.
      accelScale: 1.10 - i * 0.014,
      vmaxScale: 1.06 - i * 0.009,
      seed: hashSeed(`rung-${i}-${seed}`),
    });
  }
  return { rungs, beaten: -1 };
}

/** Run a bot's race. */
export function runBot(rung: LadderRung, kind: SimInput['kind']): RaceResult {
  const def = carDef(rung.carId);
  const input: SimInput = {
    car: def,
    build: rung.build,
    seed: rung.seed,
    kind,
  };
  const result = simulateRace(input);
  // The bot's multipliers shorten or lengthen its time.
  return {
    ...result,
    elapsedS: result.elapsedS * rung.accelScale * rung.vmaxScale,
  };
}

/**
 * Race the player against the ladder.
 *
 * The player runs a set of seeded attempts and the best one counts, the way a
 * real racer takes multiple runs at the strip. The bot runs its fixed seed.
 *
 * The prize money is what makes the economy move. The original paid out
 * wagers at Bob's Drive-In, and the winner of the ladder moved on to a
 * faster car. Here the purse scales with the rung, so climbing the ladder
 * is how a player funds the next car.
 */
export function raceLadder(
  ladder: Ladder,
  playerCar: CarDef,
  playerBuild: Build,
  kind: SimInput['kind'],
  playerSeed: number,
  attempts = 3,
): {
  won: boolean;
  playerTimeS: number;
  botTimeS: number;
  rung: LadderRung;
  purse: number;
} {
  const rungIndex = Math.min(ladder.beaten + 1, ladder.rungs.length - 1);
  const rung = ladder.rungs[rungIndex];
  if (!rung) throw new Error('ladder has no rungs');
  const botTimeS = runBot(rung, kind).elapsedS;

  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < attempts; i++) {
    const r = simulateRace({
      car: playerCar,
      build: playerBuild,
      seed: playerSeed + i,
      kind,
    });
    if (r.finished && r.elapsedS < best) best = r.elapsedS;
  }
  const playerTimeS = Number.isFinite(best) ? best : Number.POSITIVE_INFINITY;
  const won = playerTimeS < botTimeS;

  // Winning pays out. Losing pays nothing, but the wagers are small.
  const purse = won ? 40 + rung.index * 25 : 0;

  return { won, playerTimeS, botTimeS, rung, purse };
}

/**
 * An AI opponent for the asynchronous 1v1 mode: it races the player's build
 * with a handicap, so the bot is always beatable but never trivial.
 */
export function raceAgainstBot(
  playerCar: CarDef,
  playerBuild: Build,
  playerSeed: number,
  difficulty: number,
  kind: SimInput['kind'] = 'drag',
): { playerTimeS: number; botTimeS: number; won: boolean } {
  const rng = new Rng(hashSeed(`bot-${playerSeed}`));
  const botSeed = rng.int(0, 2 ** 30);

  const player = simulateRace({
    car: playerCar,
    build: playerBuild,
    seed: playerSeed,
    kind,
  });

  // The bot runs the player's own car, so the race is always about the build
  // and the seed, never about mismatched cars.
  const bot = simulateRace({
    car: playerCar,
    build: playerBuild,
    seed: botSeed,
    kind,
  });

  // Difficulty scales the bot's time. Below 1.0 the bot is faster.
  const botTimeS = bot.elapsedS * difficulty;

  return {
    playerTimeS: player.elapsedS,
    botTimeS,
    won: player.finished && player.elapsedS < botTimeS,
  };
}
