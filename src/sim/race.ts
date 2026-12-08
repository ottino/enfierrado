/**
 * Simulación de carrera determinista.
 *
 * Esta es la respuesta del DEMO a la pregunta más difícil del proyecto: ¿se
 * puede simular una carrera en un server y obtener el mismo resultado siempre,
 * en cualquier máquina? Si la respuesta es sí, la economía puede ser
 * autoritativa y el ranking significa algo.
 *
 * UNIDADES. Todo en el loop es métrico: metros, metros por segundo,
 * metros por segundo cuadrado, segundos. Los kilómetros por hora aparecen
 * solo en el resultado público. Mezclarlas fue el primer bug de este archivo.
 *
 * Reglas de diseño tomadas del juego original:
 *  - La simulación corre a un tick fijo de 72.8 Hz, la tasa que usaba el
 *    original. Un timestep variable haría que los resultados dependan del
 *    frame rate.
 *  - Cada tirada de random sale de un Rng con semilla. Sin Math.random, sin
 *    Date.
 *  - Sobre-revolucionar 0.55 s funde el motor y termina la carrera.
 *  - Las cubiertas gastadas explotan en un punto aleatorio de la carrera.
 *  - El daño se acumula por cambios bruscos de velocidad y corta potencia.
 *  - La largada del piloto no es perfecta, así que la semilla importa: el
 *    mismo auto y la misma pista dan tiempos distintos en distintas corridas,
 *    y lo que cuenta es la mejor de varias.
 */

import { Rng } from '../core/rng.js';
import { PART_BY_ID, type Build, type CarDef, type Slot } from '../core/catalog.js';

/** La tasa del timer de hardware del original. */
export const TICK_HZ = 72.8;
export const TICK_DT = 1 / TICK_HZ;

/** El cuarto de milla en metros. La distancia del drag strip. */
export const DRAG_DISTANCE_M = 402.336;

/** Segundos en zona roja antes de que el motor suelte. */
export const OVERREV_LIMIT_S = 0.55;

/** Fracción de la carrera donde puede explotar una cubierta reventada. */
const BLOWOUT_MIN_FRACTION = 0.15;
const BLOWOUT_MAX_FRACTION = 0.85;

/** Condición de cubierta debajo de la cual un reventón se vuelve posible. */
export const TIRE_BLOWOUT_CONDITION = 0.25;

/** Cuánto dura la fase de largada, en segundos. */
const LAUNCH_PHASE_S = 1.2;

/**
 * Constante de aceleración base, en m/s^2, para un auto de 280 hp y 1400 kg
 * con factor de grip 1.0 en primera. Calibrada para que un Corvette 1963
 * tuneado corra el cuarto de milla en los 12 bajos, como el real.
 */
const BASE_ACCEL = 3.05;

export type { Build };

export type RaceKind = 'drag' | 'road';

export interface RaceResult {
  /** Tiempo de la carrera en segundos. */
  elapsedS: number;
  /** Distancia recorrida en metros. */
  distanceM: number;
  /** Velocidad máxima alcanzada, en km/h. */
  topSpeedKmh: number;
  /** ¿El auto llegó al final? */
  finished: boolean;
  /** Por qué terminó la carrera, si no terminó. */
  failure: 'none' | 'blown_engine' | 'blowout' | 'crashed';
  /** Régimen del motor en la meta, en rpm. */
  finalRpm: number;
  /** Marcha en la que iba el auto en la meta. */
  finalGear: number;
  /** Daño total acumulado, 0..1. */
  damage: number;
  /** Distancia a la que explotó una cubierta, si explotó. */
  blowoutAtM: number | null;
}

/** Números derivados de una build. */
export interface CarStats {
  hp: number;
  /** Velocidad máxima posible en km/h. */
  vmaxKmh: number;
  /** Masa del chasis en kg, incluidas las ruedas y todo lo colocado. */
  mass: number;
  /** Grip de la cubierta, 1..5. */
  grip: number;
  /** Cantidad de marchas. */
  gears: number;
  /** Corte del motor en rpm. */
  redline: number;
  /**
   * Verdadero cuando la caja colocada es manual. El original solo arriesgaba
   * fundir el motor en modo manual: la automática cambia sola, la manual le
   * pide al piloto encontrar el punto de cambio y suelta si las revoluciones
   * se quedan en la roja demasiado tiempo.
   */
  manual: boolean;
}

/** Cortes de motor por familia, en rpm. */
const REDLINE_BY_FAMILY: Record<string, number> = {
  'chevy-stovebolt': 4000,
  'ford-flathead': 4800,
  'ford-yblock': 5600,
  'chevy-sbc': 6400,
  'chrysler-hemi': 6200,
};

/**
 * Calcula los stats de una build. Función pura de la build, sin estado.
 *
 * La potencia y la velocidad máxima vienen de las partes mismas: un motor
 * trae su propia potencia y su propio límite de giro, y todo lo demás suma.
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
      // Las ruedas cuentan doble: hay que acelerarlas además de llevarlas.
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
 * Multiplicación de par por marcha, relativa a primera. Las marchas cortas
 * tiran más fuerte, las largas son para crucero. Esto es lo que hace que la
 * caja importe.
 */
function torqueMultiplier(gear: number, gears: number): number {
  if (gears <= 1) return 1;
  const ratio = (gears - 1 - gear) / (gears - 1); // 1.0 en primera, 0.0 en última
  return 1.0 + 1.2 * ratio;
}

/**
 * Velocidad máxima de una marcha, en m/s. Las marchas dividen la velocidad
 * máxima del auto de forma pareja.
 */
function gearTopSpeedMs(gear: number, gears: number, vmaxKmh: number): number {
  const fraction = (gear + 1) / gears;
  return (vmaxKmh * fraction) / 3.6;
}

/** Coeficiente de fricción a partir del grip de cubierta, 1..5. */
function muFromGrip(grip: number): number {
  return 0.75 + 0.12 * (grip - 1);
}

/**
 * Corré una carrera. Pura: la misma entrada da la misma salida, siempre.
 */
export function simulateRace(input: SimInput): RaceResult {
  const { car, build, seed, kind } = input;
  const stats = computeStats(car, build);
  const rng = new Rng(seed);

  const targetDistance = kind === 'drag' ? DRAG_DISTANCE_M : 2400;

  // Una cubierta gastada puede explotar en algún punto medio de la carrera.
  // Las cubiertas nuevas nunca lo hacen, y eso es lo que hace que el desgaste
  // de cubiertas importe.
  const tireCondition = input.tireCondition ?? 1;
  const blowoutAt =
    tireCondition <= TIRE_BLOWOUT_CONDITION && rng.chance(0.35)
      ? targetDistance * rng.range(BLOWOUT_MIN_FRACTION, BLOWOUT_MAX_FRACTION)
      : null;

  // La largada no es perfecta. Por eso la semilla importa y por eso lo que
  // cuenta es la mejor de varias corridas.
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

    // El régimen del motor sigue a la velocidad de ruta dentro de la banda
    // de la marcha.
    const targetRpm = (speed / Math.max(gearTop, 1)) * stats.redline;
    rpm = Math.min(targetRpm, stats.redline);

    // Aceleración limitada por potencia, reducida por el daño.
    const powerAccel =
      BASE_ACCEL *
      hpFactor *
      massFactor *
      torqueMultiplier(gear, stats.gears) *
      (1 - damage * 0.6);

    // Las cubiertas topean lo que se puede poner al piso.
    const launch = elapsed < LAUNCH_PHASE_S ? launchFactor : 1;
    const accel = Math.min(powerAccel, tractionMax) * launch;

    // Sube de marcha cuando el motor está cerca del corte.
    if (rpm >= stats.redline * 0.94 && gear < stats.gears - 1) {
      gear++;
    }

    speed += accel * dt;
    const newGearTop = gearTopSpeedMs(gear, stats.gears, stats.vmaxKmh);
    if (speed > newGearTop) speed = newGearTop;
    if (speed < 0) speed = 0;

    // Over-rev: sostener una caja manual pasado el límite durante 0.55 s la
    // hace soltar. La automática cambia por vos, así que nunca funde el motor
    // por este camino.
    if (stats.manual && rpm >= stats.redline * 0.995) {
      overrevS += dt;
      if (overrevS >= OVERREV_LIMIT_S) {
        failure = 'blown_engine';
        break;
      }
    } else {
      overrevS = Math.max(0, overrevS - dt * 0.5);
    }

    // Una cubierta explotada tira fuerte hacia un costado y frena.
    if (blowoutAt !== null && distance >= blowoutAt && blowoutDistance === null) {
      blowoutDistance = distance;
      failure = 'blowout';
      speed *= 0.7;
      break;
    }

    distance += speed * dt;
    elapsed += dt;

    if (speed > topSpeed) topSpeed = speed;

    // Daño por rodar duro en una superficie áspera.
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
  /** Semilla para cada tirada de random de la carrera. */
  seed: number;
  kind: RaceKind;
  /**
   * Condición de las cubiertas, 0..1. Debajo de TIRE_BLOWOUT_CONDITION un
   * reventón se vuelve posible. Las cubiertas nuevas nunca explotan en el
   * demo.
   */
  tireCondition?: number;
}

/**
 * Corré la misma carrera muchas veces con semillas distintas, y reportá con
 * qué frecuencia termina y qué tan rápido suele ser. Esto es lo que necesita
 * un ladder de bots.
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
