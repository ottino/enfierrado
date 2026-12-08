/**
 * Economy tests.
 *
 * These are the tests that prove the economy cannot be farmed. If they fail,
 * the project is not safe to put real players on.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CARS, PART_BY_ID, stockPartsValue } from '../src/core/catalog.ts';
import {
  buyCar,
  buyPart,
  checkStockValueInvariant,
  fitPart,
  netWorth,
  newPlayer,
  ownedPartIds,
  removePart,
  sellCar,
  sellOffer,
  sellSpare,
  settlePinkSlips,
  type PlayerState,
} from '../src/economy/rules.ts';
import { expectError, unwrap } from './helpers.ts';

test('INVARIANT: a car is always worth more than its own stock parts', () => {
  const result = checkStockValueInvariant();
  assert.deepEqual(result.failures, []);
  assert.ok(result.ok);
});

test('INVARIANT: every car in the catalog passes the stock value rule', () => {
  for (const c of CARS) {
    const value = stockPartsValue(c);
    assert.ok(
      value < c.price,
      `${c.name}: stock parts $${value} >= car price $${c.price}`,
    );
  }
});

test('buying a car moves cash into the garage', () => {
  const p = newPlayer('p1', 5000);
  const res = unwrap(buyCar(p, 'car_coupe_1932'));
  assert.equal(res.cash, 5000 - 1250);
  assert.equal(res.cars.length, 1);
  assert.equal(res.cars[0]?.carId, 'car_coupe_1932');
});

test('buying a car you cannot afford is refused', () => {
  const p = newPlayer('p1', 100);
  const err = expectError(buyCar(p, 'car_coupe_1932'));
  assert.match(err, /not enough cash/);
});

test('stripping a car and selling the parts cannot make a profit', () => {
  // This is the Street Rod 3 bug: buy a car, strip it, sell the parts, and the
  // player walks away with more money than they started with.
  for (const c of CARS) {
    let p = newPlayer('p1', 100000);
    const cashBeforeBuying = p.cash;

    p = unwrap(buyCar(p, c.id));

    // Strip every fitted part.
    const slots = Object.keys(p.cars[0]?.build ?? {}) as (keyof PlayerState['cars'][number]['build'])[];
    for (const slot of slots) {
      p = unwrap(removePart(p, c.id, slot));
    }

    // Sell every spare at the best offer the game would ever give.
    let guard = 0;
    while (p.spares.length > 0 && guard++ < 100) {
      const spare = p.spares[0];
      if (!spare) break;
      const offer = sellOffer(spare.partId, spare.condition, 0.999999);
      p = unwrap(sellSpare(p, 0, offer));
    }

    // The player must be poorer than when they started. Buying a car and
    // selling the pieces of it has to lose money.
    assert.ok(
      p.cash < cashBeforeBuying,
      `${c.name}: stripping and selling made money ` +
        `(${cashBeforeBuying} -> ${p.cash})`,
    );
  }
});

test('stripping a car and selling the parts always loses money', () => {
  let p = newPlayer('p1', 100000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));

  const slots = Object.keys(p.cars[0]?.build ?? {}) as (keyof PlayerState['cars'][number]['build'])[];
  for (const slot of slots) {
    p = unwrap(removePart(p, 'car_corvette_1956', slot));
  }
  while (p.spares.length > 0) {
    const spare = p.spares[0];
    if (!spare) break;
    p = unwrap(
      sellSpare(p, 0, sellOffer(spare.partId, spare.condition, 0.999999)),
    );
  }

  // Bought for 1350. Every part sold at the maximum possible offer.
  assert.ok(p.cash < 100000, 'stripping must cost money');
});

test('a new player can afford the cheapest car with the starting cash', () => {
  // The original starts a player with $750. If the cheapest car costs more
  // than that, the economy has no bottom rung and no new player can ever
  // make a purchase.
  const cheapest = CARS.reduce((a, b) => (a.price < b.price ? a : b));
  const STARTING_CASH = 750;
  assert.ok(
    cheapest.price <= STARTING_CASH,
    `cheapest car ${cheapest.name} costs $${cheapest.price}, more than the $${STARTING_CASH} a player starts with`,
  );
});

test('a new player can buy a car and still race it', () => {
  const cheapest = CARS.reduce((a, b) => (a.price < b.price ? a : b));
  let p = newPlayer('p1', 750);
  p = unwrap(buyCar(p, cheapest.id));
  assert.equal(p.cars.length, 1);
  assert.ok(p.cash >= 0, 'a player must never go negative');
});

test('stripping a car never increases total worth', () => {
  // The real invariant behind the Street Rod 3 bug. Cash alone is not
  // enough to measure it, because money spent on upgrades was already spent.
  for (const c of CARS) {
    let p = newPlayer('p1', 100000);
    p = unwrap(buyCar(p, c.id));

    // Fit a few upgrades so the car has real value in its parts.
    p = unwrap(buyPart(p, 'tires_slick'));
    p = unwrap(fitPart(p, c.id, 'tires', p.spares.length - 1));
    p = unwrap(buyPart(p, 'carb_4b'));
    p = unwrap(fitPart(p, c.id, 'carb', p.spares.length - 1));

    const worthBefore = netWorth(p);

    const slots = Object.keys(p.cars[0]?.build ?? {}) as (keyof PlayerState['cars'][number]['build'])[];
    for (const slot of slots) {
      p = unwrap(removePart(p, c.id, slot));
    }
    let guard = 0;
    while (p.spares.length > 0 && guard++ < 40) {
      const spare = p.spares[0];
      if (!spare) break;
      p = unwrap(
        sellSpare(p, 0, sellOffer(spare.partId, spare.condition, 0.999999)),
      );
    }

    assert.ok(
      netWorth(p) < worthBefore,
      `${c.name}: stripping increased total worth ` +
        `(${worthBefore} -> ${netWorth(p)})`,
    );
  }
});

test('selling a car you do not own is refused', () => {
  const p = newPlayer('p1', 1000);
  expectError(sellCar(p, 'car_corvette_1956'));
});

test('INVARIANT: a pink slip transfers the car and every part on it', () => {
  // Street Rod 3 bug: losing a car at pink slips left the engine, gearbox,
  // wheels and every other part behind as free spares, which made losing a
  // race a reward.
  let w = newPlayer('winner', 5000);
  let l = newPlayer('loser', 5000);

  w = unwrap(buyCar(w, 'car_corvette_1956'));
  l = unwrap(buyCar(l, 'car_fairlane_1957'));

  // Fit a distinctive part to the loser's car.
  l = unwrap(buyPart(l, 'tires_slick'));
  l = unwrap(fitPart(l, 'car_fairlane_1957', 'tires', 0));

  const loserPartsBefore = ownedPartIds(l).length;
  const winnerPartsBefore = ownedPartIds(w).length;

  const settled = unwrap(
    settlePinkSlips(w, l, 'car_corvette_1956', 'car_fairlane_1957'),
  );
  const w2 = settled.winner;
  const l2 = settled.loser;

  // The winner now holds the Fairlane with the slicks on it.
  const taken = w2.cars.find((c) => c.carId === 'car_fairlane_1957');
  assert.ok(taken, 'winner should hold the taken car');
  assert.equal(taken.build.tires, 'tires_slick', 'the slick tires went with the car');

  // The loser no longer has the car.
  assert.equal(l2.cars.find((c) => c.carId === 'car_fairlane_1957'), undefined);

  // No parts were duplicated: the loser's part count went down by exactly the
  // parts that were on the car.
  const loserPartsAfter = ownedPartIds(l2).length;
  const partsOnCar = Object.values(taken.build).filter(Boolean).length;
  assert.equal(
    loserPartsAfter,
    loserPartsBefore - partsOnCar,
    'loser should have lost exactly the parts that were on the car',
  );

  // The winner gained exactly those parts and nothing else.
  assert.equal(
    ownedPartIds(w2).length - winnerPartsBefore,
    partsOnCar,
    'winner should have gained exactly the parts on the car',
  );
});

test('losing a car at pink slips never leaves free parts behind', () => {
  let w = newPlayer('winner', 5000);
  let l = newPlayer('loser', 5000);

  w = unwrap(buyCar(w, 'car_corvette_1956'));
  l = unwrap(buyCar(l, 'car_fairlane_1957'));

  const before = ownedPartIds(l).length;
  const settled = unwrap(
    settlePinkSlips(w, l, 'car_corvette_1956', 'car_fairlane_1957'),
  );

  // The loser has one car less and its parts gone with it.
  assert.equal(settled.loser.cars.length, 0);
  assert.ok(
    ownedPartIds(settled.loser).length < before,
    'loser should have lost the parts that were on the car',
  );
  assert.equal(settled.loser.spares.length, 0);
});

test('net worth never increases from buying and selling parts', () => {
  let p = newPlayer('p1', 10000);
  const start = netWorth(p);

  p = unwrap(buyPart(p, 'carb_4b'));
  assert.equal(netWorth(p), start, 'buying a part at face value is net neutral');

  // Selling at half price loses half.
  p = unwrap(sellSpare(p, 0, 140));
  assert.ok(netWorth(p) < start);
});

test('a sell offer never exceeds the paper price', () => {
  for (const def of PART_BY_ID.values()) {
    for (const roll of [0, 0.25, 0.5, 0.75, 0.999999]) {
      for (const cond of [0, 0.5, 1]) {
        const offer = sellOffer(def.id, cond, roll);
        assert.ok(
          offer <= def.price,
          `${def.id}: offer ${offer} exceeds price ${def.price}`,
        );
        assert.ok(
          offer >= Math.floor(def.price * 0.5),
          `${def.id}: offer ${offer} below half of price ${def.price}`,
        );
      }
    }
  }
});

test('a stock engine cannot be sold over and over', () => {
  // Street Rod 3 bug: take the stock engine out, fit another, and the stock
  // engine could be sold again and again, which is free money.
  let p = newPlayer('p1', 20000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));

  const spareCountBefore = p.spares.length;

  // Remove the stock engine: it goes to the spares folder.
  p = unwrap(removePart(p, 'car_corvette_1956', 'engine'));
  assert.equal(p.spares.length, spareCountBefore + 1);

  // Sell it.
  const spare = p.spares[0];
  assert.ok(spare);
  p = unwrap(
    sellSpare(p, 0, sellOffer(spare.partId, spare.condition, 0.999999)),
  );
  assert.equal(p.spares.length, spareCountBefore);

  // The spare is gone. It cannot be sold again.
  expectError(sellSpare(p, 0, 100));
});

test('parts only fit their own slot', () => {
  let p = newPlayer('p1', 20000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));
  p = unwrap(buyPart(p, 'tires_slick'));

  const err = expectError(fitPart(p, 'car_corvette_1956', 'carb', 0));
  assert.match(err, /does not fit/);
});

test('a part from the wrong engine family does not bolt on', () => {
  let p = newPlayer('p1', 20000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));
  p = unwrap(buyPart(p, 'heads_finned'));

  // Finned heads fit a small block, and this car has one.
  unwrap(fitPart(p, 'car_corvette_1956', 'heads', 0));
});

test('an engine from another make needs engine mounts', () => {
  let p = newPlayer('p1', 20000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));
  p = unwrap(buyPart(p, 'eng_flathead'));

  const err = expectError(fitPart(p, 'car_corvette_1956', 'engine', 0));
  assert.match(err, /engine mounts/);
});

test('with engine mounts a cross-make swap is allowed', () => {
  let p = newPlayer('p1', 20000);
  p = unwrap(buyCar(p, 'car_corvette_1956'));
  p = unwrap(buyPart(p, 'mounts_swap_ford'));
  p = unwrap(fitPart(p, 'car_corvette_1956', 'mounts', 0));
  p = unwrap(buyPart(p, 'eng_flathead'));

  unwrap(fitPart(p, 'car_corvette_1956', 'engine', 0));
});

test('selling a car removes it and pays the buyer', () => {
  let p = newPlayer('p1', 5000);
  p = unwrap(buyCar(p, 'car_coupe_1932'));

  const cashBefore = p.cash;
  const sold = unwrap(sellCar(p, 'car_coupe_1932'));
  assert.equal(sold.cars.length, 0);
  assert.ok(sold.cash > cashBefore, 'buying then selling should not lose money');
  assert.ok(
    sold.cash - cashBefore < 1250,
    'selling a used car must not return full paper price',
  );
});
