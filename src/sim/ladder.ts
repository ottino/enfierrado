/**
 * Ladder de bots.
 *
 * Un ladder es una lista de oponentes en orden. Ganarle al más nuevo trae el
 * siguiente. Cada peldaño tiene un auto, una build, y multiplicadores de
 * piloto para aceleración, velocidad máxima y tiempo de cambio.
 *
 * Los bots son deterministas dada la semilla de su peldaño. En el original,
 * el ladder era fijo por partida; acá cada peldaño tiene su propia semilla
 * para que el mismo bot siempre conduzca igual.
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
  /** Multiplicador sobre la aceleración del bot. */
  accelScale: number;
  /** Multiplicador sobre la velocidad máxima del bot. */
  vmaxScale: number;
  /** Semilla para la carrera de este bot. */
  seed: number;
}

export interface Ladder {
  rungs: LadderRung[];
  /** Índice del peldaño más alto que el jugador venció. */
  beaten: number;
}

/** El nombre de un peldaño del ladder, con el espíritu de los corredores del original. */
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
  // Un ladder simple: primero el flat rod barato, autos progresivamente
  // mejores después.
  //
  // El primer peldaño tiene que ser ganable por un auto de entrada stock. Si
  // no lo es, un jugador nuevo nunca puede ganar, nunca puede ganar plata y
  // nunca puede mejorar: la economía se bloquea en su primer peldaño. El
  // original tenía la misma propiedad en la práctica, y es la regla más
  // importante del ladder.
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
  // Primero la build de stock, después las mejoras.
  const stock = stockBuildFor(p.carId);
  Object.assign(build, stock);
  for (const partId of p.parts) {
    const slot = slotOf(partId);
    if (slot) build[slot] = partId;
  }
  return { carId: p.carId, build };
}

/**
 * La build de stock de un auto.
 *
 * Lee el catálogo directamente en lugar de mantener una segunda copia de la
 * lista de motores. Una segunda copia es como el Master Deluxe terminó sin
 * motor alguno, y un bot sin motor nunca termina una carrera.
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

/** Arma un ladder con la cantidad de peldaños dada. */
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
      // Bots mejores marcan mejores tiempos, así que los multiplicadores se
      // achican a medida que subís. El primer peldaño es deliberadamente más
      // lento que un auto de entrada stock, para que un jugador que recién
      // arranca pueda ganarlo en su primera carrera.
      accelScale: 1.10 - i * 0.014,
      vmaxScale: 1.06 - i * 0.009,
      seed: hashSeed(`rung-${i}-${seed}`),
    });
  }
  return { rungs, beaten: -1 };
}

/** Corré la carrera de un bot. */
export function runBot(rung: LadderRung, kind: SimInput['kind']): RaceResult {
  const def = carDef(rung.carId);
  const input: SimInput = {
    car: def,
    build: rung.build,
    seed: rung.seed,
    kind,
  };
  const result = simulateRace(input);
  // Los multiplicadores del bot acortan o alargan su tiempo.
  return {
    ...result,
    elapsedS: result.elapsedS * rung.accelScale * rung.vmaxScale,
  };
}

/**
 * Corré al jugador contra el ladder.
 *
 * El jugador corre una tanda de intentos con semillas y el mejor cuenta, como
 * un corredor real que hace varias pasadas en el strip. El bot corre con su
 * semilla fija.
 *
 * El premio es lo que hace moverse la economía. El original pagaba apuestas
 * en Bob's Drive-In, y el ganador del ladder pasaba a un auto más rápido.
 * Acá el purse escala con el peldaño, así que escalar el ladder es la forma
 * en que un jugador financia el próximo auto.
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

  // Ganar paga. Perder no paga nada, pero las apuestas son chicas.
  const purse = won ? 40 + rung.index * 25 : 0;

  return { won, playerTimeS, botTimeS, rung, purse };
}

/**
 * Un oponente AI para el modo 1v1 asincrónico: corre contra la build del
 * jugador con un handicap, así el bot siempre es ganable pero nunca trivial.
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

  // El bot corre con el auto del propio jugador, así que la carrera siempre
  // es sobre la build y la semilla, nunca sobre autos desparejados.
  const bot = simulateRace({
    car: playerCar,
    build: playerBuild,
    seed: botSeed,
    kind,
  });

  // La dificultad escala el tiempo del bot. Debajo de 1.0 el bot es más rápido.
  const botTimeS = bot.elapsedS * difficulty;

  return {
    playerTimeS: player.elapsedS,
    botTimeS,
    won: player.finished && player.elapsedS < botTimeS,
  };
}
