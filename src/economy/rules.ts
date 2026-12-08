/**
 * Reglas de la economía.
 *
 * Todo acá es una función pura del estado del jugador. El server las aplica;
 * el cliente únicamente renderiza el resultado. Eso es lo que hace que la
 * economía no se pueda truchar.
 *
 * Dos bugs de Street Rod 3 se arreglan acá a propósito:
 *
 *  1. "Las partes de stock de un auto valen más que el auto." En SR3 los
 *     placeholders ponían al Corvette 1956 a $1350 con $3205 de partes de
 *     stock, así que comprar un auto y despiezarlo era ganancia garantizada.
 *     Acá el invariante lo verifica la suite de tests: las partes de stock de
 *     un auto siempre cuestan menos que el auto.
 *
 *  2. "Un auto perdido en pink slips dejaba sus partes atrás." El ganador se
 *     llevaba el auto pero el perdedor se quedaba con el motor, la caja, las
 *     ruedas y todas las demás partes como repuestos gratis, lo que hacía que
 *     perder una carrera fuera un premio. Acá un pink slip transfiere el auto
 *     Y todas las partes colocadas en él.
 */

import {
  CARS,
  PART_BY_ID,
  car as carDef,
  part as partDef,
  stockBuildOf,
  stockPartsValue,
  type Build,
  type CarDef,
  type PartDef,
  type Slot,
} from '../core/catalog.js';

export interface FittedPart {
  partId: string;
  /** Condición, 0..1. */
  condition: number;
}

export interface OwnedCar {
  carId: string;
  build: Build;
  /** Condición de cada parte colocada, por slot. */
  conditions: Partial<Record<Slot, number>>;
  /** Color de pintura, solo para el beneficio del cliente. */
  color: string;
}

export interface SparePart {
  partId: string;
  condition: number;
}

export interface PlayerState {
  id: string;
  cash: number;
  /** Autos actualmente en el garage, por id de auto. */
  cars: OwnedCar[];
  /** Partes compradas pero no colocadas en ningún auto. */
  spares: SparePart[];
}

export type EconomyResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function newPlayer(id: string, cash = 750): PlayerState {
  return { id, cash, cars: [], spares: [] };
}

/**
 * Compra un auto usado del clasificado. Llega con su build de stock.
 */
export function buyCar(state: PlayerState, carId: string): EconomyResult<PlayerState> {
  const def = carDef(carId);
  if (state.cash < def.price) {
    return { ok: false, error: `not enough cash: need ${def.price}, have ${state.cash}` };
  }

  const build = stockBuildOf(def);
  const conditions: Partial<Record<Slot, number>> = {};
  for (const slot of Object.keys(build) as Slot[]) {
    // Los autos usados vienen con partes usadas.
    conditions[slot] = 0.55;
  }

  const next: PlayerState = {
    ...state,
    cash: state.cash - def.price,
    cars: [
      ...state.cars,
      { carId, build, conditions, color: '#8b1f1f' },
    ],
  };
  return { ok: true, value: next };
}

/**
 * Vende un auto. El comprador paga una fracción del precio nominal, según lo
 * bueno que esté el auto, y se lleva todo lo que tenga colocado.
 */
export function sellCar(state: PlayerState, carId: string): EconomyResult<PlayerState> {
  const owned = state.cars.find((c) => c.carId === carId);
  if (!owned) return { ok: false, error: 'car not owned' };

  const def = carDef(owned.carId);

  // Un auto despiezado se vende como chatarra, no a precio de auto usado.
  const complete =
    owned.build.engine !== undefined &&
    owned.build.transmission !== undefined &&
    owned.build.wheels !== undefined;

  let offer: number;
  if (!complete) {
    offer = Math.round(def.price * 0.1);
  } else {
    // La condición promedio de las partes colocadas maneja la oferta.
    const conds = Object.values(owned.conditions).filter(
      (c): c is number => typeof c === 'number',
    );
    const avgCond =
      conds.length > 0 ? conds.reduce((a, c) => a + c, 0) / conds.length : 0.5;

    // Del 50% al 90% del precio nominal. Nunca más del 90%.
    const fraction = 0.5 + 0.4 * avgCond;
    offer = Math.round(def.price * fraction);
  }

  const next: PlayerState = {
    ...state,
    cash: state.cash + offer,
    cars: state.cars.filter((c) => c.carId !== carId),
  };
  return { ok: true, value: next };
}

/**
 * Compra una parte del periódico. Va a la carpeta de repuestos.
 */
export function buyPart(state: PlayerState, partId: string): EconomyResult<PlayerState> {
  const def = partDef(partId);
  if (state.cash < def.price) {
    return { ok: false, error: `not enough cash: need ${def.price}, have ${state.cash}` };
  }
  const next: PlayerState = {
    ...state,
    cash: state.cash - def.price,
    spares: [...state.spares, { partId, condition: 1 }],
  };
  return { ok: true, value: next };
}

/**
 * La oferta del comprador por un repuesto. Entre el 50% y el 90% del precio
 * nominal, tirando más alto cuanto mejor la condición, y nunca igual dos
 * veces seguidas para la misma parte.
 */
export function sellOffer(partId: string, condition: number, roll: number): number {
  const def = partDef(partId);
  // Misma forma que el original: el exponente corre la frecuencia con la que
  // aparece una buena oferta, sin pasarse nunca del techo.
  const fraction = 0.5 + 0.4 * Math.pow(roll, 0.4 + 2.6 * (1 - condition));
  return Math.round(def.price * fraction);
}

/**
 * Vende un repuesto.
 */
export function sellSpare(
  state: PlayerState,
  index: number,
  offer: number,
): EconomyResult<PlayerState> {
  const spare = state.spares[index];
  if (!spare) return { ok: false, error: 'no such spare' };
  const def = partDef(spare.partId);

  // La oferta nunca puede superar el precio nominal, ni bajar de la mitad.
  const capped = Math.min(offer, def.price);
  if (capped < def.price * 0.5) {
    return { ok: false, error: 'offer too low' };
  }

  const next: PlayerState = {
    ...state,
    cash: state.cash + capped,
    spares: state.spares.filter((_, i) => i !== index),
  };
  return { ok: true, value: next };
}

/**
 * Coloca un repuesto en un auto. La parte debe entrar en el slot y en la
 * familia de motor o marca.
 */
export function fitPart(
  state: PlayerState,
  carId: string,
  slot: Slot,
  spareIndex: number,
): EconomyResult<PlayerState> {
  const idx = state.cars.findIndex((c) => c.carId === carId);
  if (idx === -1) return { ok: false, error: 'car not owned' };
  const spare = state.spares[spareIndex];
  if (!spare) return { ok: false, error: 'no such spare' };

  const def = partDef(spare.partId);
  if (def.slot !== slot) {
    return { ok: false, error: `${def.name} does not fit the ${slot} slot` };
  }

  const owned = state.cars[idx] as OwnedCar;
  const car = carDef(owned.carId);

  // El slot del motor tiene reglas propias: reemplaza el motor entero, así
  // que los chequeos de familia y marca de abajo no aplican a él. Todo lo
  // demás se atornilla a un motor y debe coincidir con su familia y marca.
  const engineId = owned.build.engine;
  const engine = engineId ? PART_BY_ID.get(engineId) : undefined;

  if (def.kind !== 'engine' && def.kind !== 'mounts') {
    // Chequeo de familia: tapas, admisión, cam, distribuidor y carburadores
    // pertenecen a una familia de motor. Una familia distinta no se atornilla.
    if (def.family && engine?.family && def.family !== engine.family) {
      return {
        ok: false,
        error: `${def.name} does not fit a ${engine.family} engine`,
      };
    }
    // Chequeo de marca.
    if (def.make && engine?.make && def.make !== engine.make) {
      return {
        ok: false,
        error: `${def.name} needs a ${def.make} engine, this car has a ${engine.make}`,
      };
    }
  }

  // Un cambio de motor entre marcas necesita soportes (mounts), que solo
  // vende el speed shop.
  if (slot === 'engine' && def.make && def.make !== car.make) {
    const mountsId = owned.build.mounts;
    const mounts = mountsId ? PART_BY_ID.get(mountsId) : undefined;
    if (!mounts) {
      return {
        ok: false,
        error: `${def.make} engine needs engine mounts to fit a ${car.make} car`,
      };
    }
    if (mounts.make !== def.make) {
      return {
        ok: false,
        error: `these engine mounts are for a ${mounts.make} engine, not a ${def.make} one`,
      };
    }
  }

  // Lo que había en el slot sale y vuelve a la carpeta de repuestos.
  const displaced = owned.build[slot];
  const newSpares = [...state.spares];
  newSpares.splice(spareIndex, 1);
  if (displaced) {
    newSpares.push({
      partId: displaced,
      condition: owned.conditions[slot] ?? 0.5,
    });
  }

  const cars = [...state.cars];
  cars[idx] = {
    ...owned,
    build: { ...owned.build, [slot]: def.id },
    conditions: { ...owned.conditions, [slot]: spare.condition },
  };

  return { ok: true, value: { ...state, cars, spares: newSpares } };
}

/**
 * Quita una parte de un auto. Va a la carpeta de repuestos con su condición.
 */
export function removePart(
  state: PlayerState,
  carId: string,
  slot: Slot,
): EconomyResult<PlayerState> {
  const idx = state.cars.findIndex((c) => c.carId === carId);
  if (idx === -1) return { ok: false, error: 'car not owned' };
  const owned = state.cars[idx] as OwnedCar;
  const partId = owned.build[slot];
  if (!partId) return { ok: false, error: `nothing fitted in the ${slot} slot` };
  const condition = owned.conditions[slot] ?? 0.5;

  const cars = [...state.cars];
  const build = { ...owned.build };
  delete build[slot];
  const conditions = { ...owned.conditions };
  delete conditions[slot];
  cars[idx] = { ...owned, build, conditions };

  return {
    ok: true,
    value: {
      ...state,
      cars,
      spares: [...state.spares, { partId, condition }],
    },
  };
}

/**
 * Resuelve una carrera de pink slips entre dos jugadores.
 *
 * El ganador se lleva el auto del perdedor Y todas las partes colocadas en
 * él. El perdedor se queda con sus propios repuestos. Este es el arreglo del
 * bug de SR3 "el auto perdido en pink slips deja sus partes atrás": perder
 * tiene que costar algo.
 */
export function settlePinkSlips(
  winner: PlayerState,
  loser: PlayerState,
  winnerCarId: string,
  loserCarId: string,
): EconomyResult<{ winner: PlayerState; loser: PlayerState }> {
  const wi = winner.cars.findIndex((c) => c.carId === winnerCarId);
  const li = loser.cars.findIndex((c) => c.carId === loserCarId);
  if (wi === -1) return { ok: false, error: 'winner does not own that car' };
  if (li === -1) return { ok: false, error: 'loser does not own that car' };

  const takenCar = loser.cars[li] as OwnedCar;

  // El auto transferido mantiene su build y las condiciones de sus partes.
  // Nada se duplica y nada queda atrás.
  //
  // El ganador SUMA el auto tomado a su garage. Se queda con el auto con el
  // que corrió, que es todo el punto de ganar.
  const winnerCars = [
    ...winner.cars,
    {
      carId: takenCar.carId,
      build: { ...takenCar.build },
      conditions: { ...takenCar.conditions },
      color: takenCar.color,
    },
  ];

  const loserCars = [...loser.cars];
  loserCars.splice(li, 1);

  return {
    ok: true,
    value: {
      winner: { ...winner, cars: winnerCars },
      loser: { ...loser, cars: loserCars },
    },
  };
}

/**
 * Paga el premio (purse) de una carrera al cash del jugador. Las carreras
 * pagan en Bob's Drive-In, que es lo que financia el próximo auto en el
 * original.
 */
export function payPurse(state: PlayerState, amount: number): PlayerState {
  if (amount <= 0) return state;
  return { ...state, cash: state.cash + amount };
}

/**
 * El invariante que hace segura la economía: para cada auto, las partes que
 * vienen con él valen menos que el auto.
 */
export function checkStockValueInvariant(): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  for (const c of CARS) {
    const value = stockPartsValue(c);
    if (value >= c.price) {
      failures.push(
        `${c.name}: stock parts worth $${value} but the car costs $${c.price}`,
      );
    }
  }
  return { ok: failures.length === 0, failures };
}

/**
 * Cuánto vale un auto ahora mismo.
 *
 * Un auto completo vale su precio nominal, y ese precio ya incluye las
 * partes colocadas. Un auto despiezado vale chatarra: el original decía que
 * un auto nunca vale menos de un décimo de su precio nominal.
 *
 * Las partes que salen de un auto despiezado se cuentan aparte, en la
 * carpeta de repuestos, así que acá no se deben contar también. Contarlas
 * dos veces es lo que hacía que un auto despiezado valiera más que uno
 * completo.
 */
export function carValue(state: PlayerState, owned: OwnedCar): number {
  const def = carDef(owned.carId);

  let fitted = 0;
  for (const partId of Object.values(owned.build)) {
    if (!partId) continue;
    fitted += PART_BY_ID.get(partId)?.price ?? 0;
  }

  const complete =
    owned.build.engine !== undefined &&
    owned.build.transmission !== undefined &&
    owned.build.wheels !== undefined;

  if (complete) {
    // El precio nominal ya cubre las partes de stock. Cualquier cosa colocada
    // sobre el stock es valor extra que el dueño pagó.
    const stockValue = stockPartsValue(def);
    return def.price + Math.max(0, fitted - stockValue);
  }

  // Despiezado: chatarra por la carcasa, más lo que siga atornillado.
  return def.price * 0.1 + fitted;
}

/**
 * Valor nominal total de todo lo que posee un jugador. Lo usan los tests.
 *
 * Deliberadamente conservador: una parte colocada solo vale lo que fetcharía
 * por sí sola, y un auto completo vale su precio nominal. Los dos nunca se
 * cuentan doble, porque el precio nominal de un auto completo ya cubre lo
 * que está atornillado a él.
 */
export function netWorth(state: PlayerState): number {
  const carTotal = state.cars.reduce(
    (sum, c) => sum + carValue(state, c),
    0,
  );
  const spareValue = state.spares.reduce(
    (sum, s) => sum + (PART_BY_ID.get(s.partId)?.price ?? 0),
    0,
  );
  return state.cash + carTotal + spareValue;
}

/** Cada parte que posee un jugador, colocada o repuesto, como lista de ids. */
export function ownedPartIds(state: PlayerState): string[] {
  const fitted = state.cars.flatMap((c) =>
    Object.values(c.build).filter((p): p is string => Boolean(p)),
  );
  const spares = state.spares.map((s) => s.partId);
  return [...fitted, ...spares];
}
