/**
 * Headless demo.
 *
 * Plays a full session with no browser and no server, so the whole loop can
 * be checked from a terminal or from CI.
 *
 * The loop is the one the original had: start with a cheap car, race the
 * ladder for money, spend the money on parts, race again and climb.
 *
 * Run: npx tsx src/demo/headless.ts
 */

import { CARS, stockBuildOf } from '../core/catalog.js';
import {
  buyCar,
  buyPart,
  checkStockValueInvariant,
  fitPart,
  netWorth,
  newPlayer,
  payPurse,
  removePart,
  sellCar,
  sellOffer,
  sellSpare,
  type PlayerState,
} from '../economy/rules.js';
import { makeLadder, raceLadder } from '../sim/ladder.js';

function rule(title: string) {
  console.log('\n' + title);
  console.log('-'.repeat(title.length));
}

function showPlayer(p: PlayerState) {
  console.log(`  cash: $${p.cash}`);
  for (const c of p.cars) {
    const name = CARS.find((x) => x.id === c.carId)?.name ?? c.carId;
    console.log(`  car:  ${name}`);
  }
  console.log(`  spares: ${p.spares.length}`);
}

const invariant = checkStockValueInvariant();
console.log(
  invariant.ok
    ? 'ECONOMY INVARIANT: every car is worth more than its own stock parts'
    : `ECONOMY INVARIANT FAILED:\n${invariant.failures.join('\n')}`,
);

rule('1. Buy a used car from the classifieds');
// The original starts a player with $750. The cheapest car in the catalog is
// $620, so that money buys exactly one entry car and nothing else. That is
// the bottom rung of the economy, and it has to exist.
let player = newPlayer('demo', 750);
const bought = buyCar(player, 'car_master_1938');
if (!bought.ok) {
  console.log(`  cannot buy the car: ${bought.error}`);
  process.exit(1);
}
player = bought.value;
console.log('  bought a 1938 Chevrolet Master Deluxe for $620');
showPlayer(player);

const owned = player.cars[0];
if (!owned) {
  console.log('  no car in the garage, something is wrong');
  process.exit(1);
}

const ladder = makeLadder(10);

/**
 * Race the current car against the ladder and bank the purse.
 * Returns the ladder result.
 */
function raceForMoney(seed: number) {
  const car = CARS.find((c) => c.id === owned!.carId)!;
  const current = player.cars[0];
  if (!current) return null;
  const result = raceLadder(ladder, car, current.build, 'drag', seed, 3);
  console.log(
    `  vs ${result.rung.name}: you ${result.playerTimeS.toFixed(2)}s, bot ${result.botTimeS.toFixed(2)}s`,
  );
  console.log(
    `  ${result.won ? 'you win' : 'you lose'}, purse $${result.purse}`,
  );
  player = payPurse(player, result.purse);
  return result;
}

rule('2. Race the ladder');
raceForMoney(12345);
showPlayer(player);

rule('3. Earn money until the car can be tuned');
// The original loop: race, win, spend, race again. The demo repeats the
// ladder race until there is enough for the first upgrade.
let guard = 0;
while (player.cash < 320 && guard++ < 12) {
  raceForMoney(12345 + guard);
}
console.log(`  after ${guard} more races, cash is $${player.cash}`);

rule('4. Tune the car in the garage');
for (const [slot, partId] of [
  ['tires', 'tires_slick'],
  ['carb', 'carb_4b'],
] as const) {
  const p = buyPart(player, partId);
  if (!p.ok) {
    console.log(`  cannot buy ${partId}: ${p.error}`);
    continue;
  }
  player = p.value;
  const idx = player.spares.length - 1;
  const f = fitPart(player, owned.carId, slot, idx);
  if (f.ok) {
    player = f.value;
    console.log('  fitted ' + partId);
  } else {
    console.log(`  cannot fit ${partId}: ${f.error}`);
  }
}
showPlayer(player);

rule('5. Race again with the tuned car');
raceForMoney(999);
showPlayer(player);

rule('6. Strip the car and sell every part (must lose money)');
// The right comparison is total worth, not cash alone: the money spent on
// upgrades was already spent, so cash alone would flatter the strip.
const worthBefore = netWorth(player);
const cashBefore = player.cash;
const slots = Object.keys(player.cars[0]?.build ?? {}) as (keyof PlayerState['cars'][number]['build'])[];
for (const slot of slots) {
  const r = removePart(player, owned.carId, slot);
  if (r.ok) player = r.value;
}
let sellGuard = 0;
while (player.spares.length > 0 && sellGuard++ < 40) {
  const spare = player.spares[0];
  if (!spare) break;
  const offer = sellOffer(spare.partId, spare.condition, 0.999999);
  const r = sellSpare(player, 0, offer);
  if (!r.ok) break;
  player = r.value;
}
const worthAfter = netWorth(player);
console.log(`  cash $${cashBefore} -> $${player.cash}`);
console.log(`  total worth $${worthBefore} -> $${worthAfter}`);
console.log(
  worthAfter < worthBefore
    ? '  OK: stripping the car cost money, as it must'
    : '  BUG: stripping the car made money',
);

rule('7. Sell the empty car back');
const sold = sellCar(player, owned.carId);
if (sold.ok) {
  console.log(`  cash is now $${sold.value.cash}`);
}

console.log('\nDone.\n');
