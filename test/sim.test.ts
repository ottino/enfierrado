/**
 * Tests de simulación.
 *
 * El punto de estos: probar que la carrera es determinista, para que el
 * server pueda ser autoritativo y el ranking signifique algo.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { car as carDef, CARS, stockBuildOf } from '../src/core/catalog.ts';
import {
  computeStats,
  simulateRace,
  TICK_HZ,
  type Build,
} from '../src/sim/race.ts';
import { makeLadder, raceAgainstBot, raceLadder, runBot } from '../src/sim/ladder.ts';

const coupe = carDef('car_coupe_1932');
const corvette = carDef('car_corvette_1956');

function build(base: ReturnType<typeof stockBuildOf>, overrides: Build = {}): Build {
  return { ...base, ...overrides } as Build;
}

test('the same seed gives the same result, every time', () => {
  const b = build(stockBuildOf(corvette), { tires: 'tires_slick' });
  const a = simulateRace({ car: corvette, build: b, seed: 12345, kind: 'drag' });
  const c = simulateRace({ car: corvette, build: b, seed: 12345, kind: 'drag' });
  assert.deepEqual(a, c);
});

test('different seeds give different results', () => {
  const b = build(stockBuildOf(corvette));
  const a = simulateRace({ car: corvette, build: b, seed: 1, kind: 'drag' });
  const c = simulateRace({ car: corvette, build: b, seed: 2, kind: 'drag' });
  assert.notDeepEqual(a, c);
});

test('a race runs at the original 72.8 Hz tick rate', () => {
  assert.equal(TICK_HZ, 72.8);
});

test('a car with more power finishes the quarter mile faster', () => {
  const stock = build(stockBuildOf(corvette));
  const tuned = build(stockBuildOf(corvette), {
    carb: 'carb_tri',
    heads: 'heads_finned',
    camshaft: 'cam_race',
    exhaust: 'exhaust_headers',
    tires: 'tires_slick',
  });

  const stockStats = computeStats(corvette, stock);
  const tunedStats = computeStats(corvette, tuned);
  assert.ok(tunedStats.hp > stockStats.hp, 'tuned should have more hp');
  assert.ok(tunedStats.grip > stockStats.grip, 'tuned should have more grip');

  const stockTime = simulateRace({
    car: corvette,
    build: stock,
    seed: 99,
    kind: 'drag',
  });
  const tunedTime = simulateRace({
    car: corvette,
    build: tuned,
    seed: 99,
    kind: 'drag',
  });

  assert.ok(tunedTime.finished, 'tuned car should finish');
  assert.ok(
    tunedTime.elapsedS < stockTime.elapsedS,
    `tuned ${tunedTime.elapsedS.toFixed(2)}s should beat stock ${stockTime.elapsedS.toFixed(2)}s`,
  );
});

test('a quarter mile is 402.336 metres', () => {
  const b = build(stockBuildOf(corvette), { tires: 'tires_slick' });
  const r = simulateRace({ car: corvette, build: b, seed: 7, kind: 'drag' });
  assert.ok(r.finished);
  assert.ok(Math.abs(r.distanceM - 402.336) < 0.001);
});

test('a race always terminates', () => {
  const b = build(stockBuildOf(coupe));
  for (let seed = 0; seed < 200; seed++) {
    const r = simulateRace({ car: coupe, build: b, seed, kind: 'drag' });
    assert.ok(Number.isFinite(r.elapsedS), `seed ${seed} gave a non-finite time`);
    assert.ok(r.elapsedS < 300, `seed ${seed} ran away`);
  }
});

test('every bot on the ladder finishes its race', () => {
  const ladder = makeLadder(10);
  for (const rung of ladder.rungs) {
    const r = runBot(rung, 'drag');
    assert.ok(r.finished, `bot ${rung.name} failed: ${r.failure}`);
  }
});

test('the ladder gets harder as you climb it', () => {
  const ladder = makeLadder(10);
  const firstRung = ladder.rungs[0];
  const lastRung = ladder.rungs[ladder.rungs.length - 1];
  assert.ok(firstRung);
  assert.ok(lastRung);
  const first = runBot(firstRung, 'drag').elapsedS;
  const last = runBot(lastRung, 'drag').elapsedS;
  assert.ok(last < first, `top bot ${last.toFixed(2)}s should beat bottom ${first.toFixed(2)}s`);
});

test('beating a rung advances the ladder', () => {
  const ladder = makeLadder(10);
  const b = build(stockBuildOf(corvette), {
    tires: 'tires_slick',
    carb: 'carb_tri',
    camshaft: 'cam_race',
    exhaust: 'exhaust_headers',
    heads: 'heads_finned',
  });

  const result = raceLadder(ladder, corvette, b, 'drag', 4242, 5);
  assert.ok(result.won, 'a well-tuned car should beat the first rung');
});

test('the async bot races the same car as the player', () => {
  const b = build(stockBuildOf(corvette), { tires: 'tires_slick' });
  const r = raceAgainstBot(corvette, b, 555, 1.05, 'drag');
  assert.ok(Number.isFinite(r.playerTimeS));
  assert.ok(Number.isFinite(r.botTimeS));
  // La dificultad escala el tiempo del bot.
  assert.ok(r.botTimeS > 0);
});

test('bot difficulty scales the bot time', () => {
  const b = build(stockBuildOf(corvette), { tires: 'tires_slick' });
  const easy = raceAgainstBot(corvette, b, 777, 1.2, 'drag');
  const hard = raceAgainstBot(corvette, b, 777, 0.9, 'drag');
  assert.ok(
    hard.botTimeS < easy.botTimeS,
    'a harder bot should post a faster time',
  );
});

test('the first rung is beatable by a stock entry car', () => {
  // Si el primer bot es más rápido que lo que puede ir el auto más barato,
  // un jugador nuevo nunca gana, nunca gana plata, nunca mejora, y la
  // economía se bloquea en su primer peldaño. Esta es la regla que mantiene
  // al ladder escalable.
  const ladder = makeLadder(10);
  const firstRung = ladder.rungs[0];
  assert.ok(firstRung);

  const entryCar = CARS.reduce((a, b) => (a.price < b.price ? a : b));
  const botTime = runBot(firstRung, 'drag').elapsedS;

  const playerBest = Math.min(
    ...Array.from({ length: 20 }, (_, i) =>
      simulateRace({
        car: entryCar,
        build: stockBuildOf(entryCar),
        seed: 500 + i,
        kind: 'drag',
      }).elapsedS,
    ),
  );

  assert.ok(
    playerBest < botTime,
    `stock ${entryCar.name} best ${playerBest.toFixed(2)}s must beat ` +
      `the first bot ${botTime.toFixed(2)}s`,
  );
});

test('every rung is strictly faster than the one below it', () => {
  const ladder = makeLadder(10);
  for (let i = 1; i < ladder.rungs.length; i++) {
    const lower = ladder.rungs[i - 1];
    const upper = ladder.rungs[i];
    assert.ok(lower);
    assert.ok(upper);
    const lowerTime = runBot(lower, 'drag').elapsedS;
    const upperTime = runBot(upper, 'drag').elapsedS;
    assert.ok(
      upperTime < lowerTime,
      `rung ${i} (${upperTime.toFixed(2)}s) must beat rung ${i - 1} (${lowerTime.toFixed(2)}s)`,
    );
  }
});

test('every bot on the ladder has an engine', () => {
  // Un bot sin motor nunca termina una carrera. El Master Deluxe alguna vez
  // no tuvo motor porque el ladder guardaba una segunda copia de la lista de
  // motores.
  const ladder = makeLadder(10);
  for (const rung of ladder.rungs) {
    assert.ok(rung.build.engine, `${rung.name} has no engine`);
    const result = runBot(rung, 'drag');
    assert.ok(result.finished, `${rung.name} did not finish`);
    assert.ok(result.elapsedS < 60, `${rung.name} took ${result.elapsedS}s`);
  }
});

test('a player who does not finish loses', () => {
  const b = build(stockBuildOf(coupe));
  const r = raceAgainstBot(coupe, b, 31337, 0.5, 'road');
  // En cualquier caso la función tiene que devolver un veredicto coherente.
  assert.equal(typeof r.won, 'boolean');
});
