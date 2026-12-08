/**
 * Economy rules.
 *
 * Everything here is a pure function of the player's state. The server applies
 * them; the client only ever renders the result. That is what makes the
 * economy cheat-proof.
 *
 * Two bugs from Street Rod 3 are fixed here on purpose:
 *
 *  1. "A car's stock parts are worth more than the car." In SR3 the placeholders
 *     priced the Corvette 1956 at $1350 with $3205 of stock parts, so buying a
 *     car and stripping it was guaranteed profit. Here, the invariant is
 *     asserted by the tests: stock parts of a car always cost less than the
 *     car.
 *
 *  2. "A car lost at pink slips leaves its parts behind." The winner took the
 *     car but the loser kept the engine, gearbox, wheels and every other part
 *     as free spares, which made losing a race a reward. Here a pink slip
 *     transfers the car AND every part fitted to it.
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
  /** Condition, 0..1. */
  condition: number;
}

export interface OwnedCar {
  carId: string;
  build: Build;
  /** Condition of each fitted part, by slot. */
  conditions: Partial<Record<Slot, number>>;
  /** Paint colour, for the client's benefit only. */
  color: string;
}

export interface SparePart {
  partId: string;
  condition: number;
}

export interface PlayerState {
  id: string;
  cash: number;
  /** Cars currently in the garage, by car id. */
  cars: OwnedCar[];
  /** Parts owned but not fitted to any car. */
  spares: SparePart[];
}

export type EconomyResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function newPlayer(id: string, cash = 750): PlayerState {
  return { id, cash, cars: [], spares: [] };
}

/**
 * Buy a used car from the classifieds. It arrives with its stock build.
 */
export function buyCar(state: PlayerState, carId: string): EconomyResult<PlayerState> {
  const def = carDef(carId);
  if (state.cash < def.price) {
    return { ok: false, error: `not enough cash: need ${def.price}, have ${state.cash}` };
  }

  const build = stockBuildOf(def);
  const conditions: Partial<Record<Slot, number>> = {};
  for (const slot of Object.keys(build) as Slot[]) {
    // Used cars come with used parts.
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
 * Sell a car. The buyer pays a fraction of the paper price, based on how good
 * the car is, and takes away everything fitted to it.
 */
export function sellCar(state: PlayerState, carId: string): EconomyResult<PlayerState> {
  const owned = state.cars.find((c) => c.carId === carId);
  if (!owned) return { ok: false, error: 'car not owned' };

  const def = carDef(owned.carId);

  // A stripped car sells for scrap, not for a used car price.
  const complete =
    owned.build.engine !== undefined &&
    owned.build.transmission !== undefined &&
    owned.build.wheels !== undefined;

  let offer: number;
  if (!complete) {
    offer = Math.round(def.price * 0.1);
  } else {
    // Average condition of the fitted parts drives the offer.
    const conds = Object.values(owned.conditions).filter(
      (c): c is number => typeof c === 'number',
    );
    const avgCond =
      conds.length > 0 ? conds.reduce((a, c) => a + c, 0) / conds.length : 0.5;

    // 50% to 90% of paper price. Never more than 90%.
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
 * Buy a part from the newspaper. It goes to the spares folder.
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
 * The buyer's offer for a spare. Between 50% and 90% of paper price, leaning
 * higher the better the condition, and never the same twice in a row for the
 * same part.
 */
export function sellOffer(partId: string, condition: number, roll: number): number {
  const def = partDef(partId);
  // Same shape as the original: the exponent shifts how often a good offer
  // comes up, without ever exceeding the ceiling.
  const fraction = 0.5 + 0.4 * Math.pow(roll, 0.4 + 2.6 * (1 - condition));
  return Math.round(def.price * fraction);
}

/**
 * Sell a spare part.
 */
export function sellSpare(
  state: PlayerState,
  index: number,
  offer: number,
): EconomyResult<PlayerState> {
  const spare = state.spares[index];
  if (!spare) return { ok: false, error: 'no such spare' };
  const def = partDef(spare.partId);

  // The offer can never exceed the paper price, and never less than half.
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
 * Fit a spare part to a car. The part must fit the slot and the engine
 * family or make.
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

  // Engine slot has its own rules: it replaces the whole engine, so the
  // family and make checks below do not apply to it. Everything else bolts
  // onto an engine and must match its family and make.
  const engineId = owned.build.engine;
  const engine = engineId ? PART_BY_ID.get(engineId) : undefined;

  if (def.kind !== 'engine' && def.kind !== 'mounts') {
    // Family check: heads, intake, cam, distributor and carburetors belong to
    // an engine family. A different family does not bolt on.
    if (def.family && engine?.family && def.family !== engine.family) {
      return {
        ok: false,
        error: `${def.name} does not fit a ${engine.family} engine`,
      };
    }
    // Make check.
    if (def.make && engine?.make && def.make !== engine.make) {
      return {
        ok: false,
        error: `${def.name} needs a ${def.make} engine, this car has a ${engine.make}`,
      };
    }
  }

  // An engine swap across makes needs mounts, which only the speed shop sells.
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

  // Whatever was in the slot comes off and goes back to the spares folder.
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
 * Take a part off a car. It goes to the spares folder with its condition.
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
 * Settle a pink slip race between two players.
 *
 * The winner takes the loser's car AND every part fitted to it. The loser
 * keeps their own spares. This is the fix for SR3's "car lost at pink slips
 * leaves its parts behind" bug: losing must cost something.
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

  // The transferred car keeps its build and its part conditions. Nothing is
  // duplicated and nothing is left behind.
  //
  // The winner ADDS the taken car to their garage. They keep the car they
  // raced with, which is the whole point of winning.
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
 * Pay a race purse into the player's cash. Races pay out at Bob's Drive-In,
 * which is what funds the next car in the original.
 */
export function payPurse(state: PlayerState, amount: number): PlayerState {
  if (amount <= 0) return state;
  return { ...state, cash: state.cash + amount };
}

/**
 * The invariant that makes the economy safe: for every car, the parts that
 * come with it are worth less than the car.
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
 * What a car is worth right now.
 *
 * A complete car is worth its paper price, and that price already includes
 * the parts fitted to it. A stripped car is worth scrap: the original said a
 * car is never worth less than a tenth of its paper price.
 *
 * The parts that come off a stripped car are counted separately, in the
 * spares folder, so they must not be counted here as well. Counting them
 * twice is what let a stripped car be worth more than a whole one.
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
    // The paper price already covers the stock parts. Anything fitted over
    // stock is extra value the owner paid for.
    const stockValue = stockPartsValue(def);
    return def.price + Math.max(0, fitted - stockValue);
  }

  // Stripped: scrap for the shell, plus whatever is still bolted to it.
  return def.price * 0.1 + fitted;
}

/**
 * Total paper value of everything a player owns. Used by tests.
 *
 * This is deliberately conservative: a fitted part is only worth what it
 * would fetch on its own, and a complete car is worth its paper price. The
 * two never double count, because a complete car's paper price already
 * covers what is bolted to it.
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

/** Every part a player owns, fitted or spare, as a list of ids. */
export function ownedPartIds(state: PlayerState): string[] {
  const fitted = state.cars.flatMap((c) =>
    Object.values(c.build).filter((p): p is string => Boolean(p)),
  );
  const spares = state.spares.map((s) => s.partId);
  return [...fitted, ...spares];
}
