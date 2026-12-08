/**
 * Rutas de la API.
 *
 * El server es la autoridad para todo lo que importa. El cliente manda
 * intención (qué auto, qué slot) y recibe estado. El cliente nunca manda una
 * posición, un tiempo ni un resultado.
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

/** Store de jugadores en memoria. El demo todavía no necesita base de datos. */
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
  /** El catálogo que renderiza el cliente: autos, partes, precios. */
  '/api/catalog': () => ({
    cars: CARS.map((c) => ({
      ...c,
      stockPartsValue: stockPartsValue(c),
    })),
    parts: [...PART_BY_ID.values()],
  }),

  /** El estado completo de un jugador. */
  '/api/state': (body) => getPlayer(String(body.playerId ?? 'demo')),

  /** Compra un auto del clasificado. */
  '/api/buy-car': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = buyCar(getPlayer(id), String(body.carId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Vende un auto. */
  '/api/sell-car': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = sellCar(getPlayer(id), String(body.carId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Compra una parte. */
  '/api/buy-part': (body) => {
    const id = String(body.playerId ?? 'demo');
    const result = buyPart(getPlayer(id), String(body.partId ?? ''));
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Preguntale al server cuánto paga por un repuesto. El cliente nunca decide. */
  '/api/sell-offer': (body) => {
    const id = String(body.playerId ?? 'demo');
    const p = getPlayer(id);
    const index = Number(body.index ?? -1);
    const spare = p.spares[index];
    if (!spare) return { error: 'no such spare' };
    // La tirada sale del server para que el cliente no pueda empujar la
    // oferta hacia arriba.
    const roll = Math.random();
    return {
      offer: sellOffer(spare.partId, spare.condition, roll),
      partId: spare.partId,
      condition: spare.condition,
    };
  },

  /** Aceptá o rechazá una oferta. */
  '/api/sell-spare': (body) => {
    const id = String(body.playerId ?? 'demo');
    const index = Number(body.index ?? -1);
    const offer = Number(body.offer ?? 0);
    const result = sellSpare(getPlayer(id), index, offer);
    if (!result.ok) return { error: result.error };
    setPlayer(id, result.value);
    return result.value;
  },

  /** Coloca un repuesto en un auto. */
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

  /** Quita una parte de un auto. */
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
   * Corré el auto del jugador contra un oponente AI.
   *
   * El server elige la semilla. El cliente no puede elegir una afortunada,
   * que es lo que hace que el ranking signifique algo.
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
   * Corré contra el ladder. El jugador corre tres intentos y el mejor
   * cuenta, como un corredor real que hace varias pasadas en el strip.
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

    // Ganar paga. El purse es lo que financia el próximo auto.
    const next = payPurse(p, result.purse);
    setPlayer(id, next);

    return { ...result, seed, cash: next.cash };
  },

  /** Simulá una carrera de una build dada, para que el cliente la anime. */
  '/api/simulate': (body) => {
    const carId = String(body.carId ?? '');
    const car = CARS.find((c) => c.id === carId);
    if (!car) return { error: 'unknown car' };
    const build = (body.build ?? {}) as never;
    const seed = Number(body.seed ?? 1);
    return simulateRace({ car, build, seed, kind: 'drag' });
  },
};
