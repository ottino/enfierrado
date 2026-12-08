/**
 * API routes.
 *
 * The server is the authority for everything that matters. The client sends
 * intent (which car, which slot) and receives state. The client never sends
 * a position, a time or a result.
 */

import { CARS, PART_BY_ID, stockPartsValue } from '../core/catalog.js';
import {
  buyCar,
  buyPart,
  fitPart,
  newPlayer,
  payPurse,
  removePart,
  sellCar,
  sellOffer,
  sellSpare,
  type PlayerState,
} from '../economy/rules.js';
import { makeLadder, raceAgainstBot, raceLadder } from '../sim/ladder.js';
import { simulateRace } from '../sim/race.js';
import type { Slot } from '../core/catalog.js';

/** In-memory player store. The demo does not need a database yet. */
const players = new Map<string, PlayerState>();

function getPlayer(id: string): PlayerState {
  let p = players.get(id);
  if (!p) {
    p = newPlayer(id, 750);
    players.set(id, p);
  }
  return p;
}

function setPlayer(id: string, p: PlayerState): void {
  players.set(id, p);
}

export type RouteHandler = (
  body: Record<string, unknown>,
  url: URL,
) => unknown;

export const ROUTES: Record<string, RouteHandler> = {
  /** The catalog the client renders: cars, parts, prices. */
  '/api/catalog': () => ({
    cars: CARS.map((c) => ({
      ...c,
      stockPartsValue: stockPartsValue(c),
    })),
    parts: [...PART_BY_ID.values()],
  }),

  /** A player's full state. */
  '/api/state': (body) => getPlayer(String(body.playerId ?? 'demo')),

  /** Buy a car from the classifieds. */
  '/api/buy-car': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = buyCar(getPlayer(id), String(body.carId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Sell a car. */
  '/api/sell-car': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = sellCar(getPlayer(id), String(body.carId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Buy a part. */
  '/api/buy-part': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = buyPart(getPlayer(id), String(body.partId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Ask the server what it will pay for a spare. The client never decides. */
  '/api/sell-offer': (body) => {
    const id = String(body.playerId ?? 'demo');
    const p = getPlayer(id);
    const index = Number(body.index ?? -1);
    const spare = p.spares[index];
    if (!spare) return { error: 'no such spare' };
    // The roll comes from the server so the client cannot push the offer up.
    const roll = Math.random();
    return {
      offer: sellOffer(spare.partId, spare.condition, roll),
      partId: spare.partId,
      condition: spare.condition,
    };
  },

  /** Accept or reject an offer. */
  '/api/sell-spare': (body) => {
    const id = String(body.playerId ?? 'demo');
    const index = Number(body.index ?? -1);
    const offer = Number(body.offer ?? 0);
    const result = sellSpare(getPlayer(id), index, offer);
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Fit a spare part to a car. */
  '/api/fit': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = fitPart(
      getPlayer(id),
      String(body.carId ?? ''),
      String(body.slot ?? '') as Slot,
      Number(body.spareIndex ?? -1),
    );
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Take a part off a car. */
  '/api/remove': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = removePart(
      getPlayer(id),
      String(body.carId ?? ''),
      String(body.slot ?? '') as Slot,
    );
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /**
   * Race the player's car against an AI opponent.
   *
   * The server picks the seed. The client cannot choose a lucky one, which
   * is what makes the ranking meaningful.
   */
  '/api/race-bot': (body) => {
    const id = String(body.playerId ?? 'demo');
    const p = getPlayer(id);
    const carId = String(body.carId ?? '');
    const car = CARS.find((c) => c.id === carId);
    if (!car) return { error: 'unknown car' };
    const owned = p.cars.find((c) => c.carId === carId);
    if (!owned) return { error: 'car not owned' };

    const difficulty = Number(body.difficulty ?? 1.05);
    const seed = Math.floor(Math.random() * 2 ** 30);
    const result = raceAgainstBot(car, owned.build, seed, difficulty, 'drag');
    return { ...result, seed };
  },

  /**
   * Race against the ladder. The player runs three attempts and the best
   * counts, the way a real racer takes several runs at the strip.
   */
  '/api/race-ladder': (body) => {
    const id = String(body.playerId ?? 'demo');
    const p = getPlayer(id);
    const carId = String(body.carId ?? '');
    const car = CARS.find((c) => c.id === carId);
    if (!car) return { error: 'unknown car' };
    const owned = p.cars.find((c) => c.carId === carId);
    if (!owned) return { error: 'car not owned' };

    const ladder = makeLadder(10);
    const seed = Math.floor(Math.random() * 2 ** 30);
    const result = raceLadder(ladder, car, owned.build, 'drag', seed, 3);

    // Winning pays out. The purse is what funds the next car.
    const next = payPurse(p, result.purse);
    setPlayer(id, next);

    return { ...result, seed, cash: next.cash };
  },

  /** Simulate one race of a given build, for the client to animate. */
  '/api/simulate': (body) => {
    const carId = String(body.carId ?? '');
    const car = CARS.find((c) => c.id === carId);
    if (!car) return { error: 'unknown car' };
    const build = (body.build ?? {}) as never;
    const seed = Number(body.seed ?? 1);
    return simulateRace({ car, build, seed, kind: 'drag' });
  },
};
