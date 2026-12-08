/**
 * Script de calibración. No es parte del juego.
 *
 * Imprime el tiempo de cuarto de milla de cada auto, stock y tuneado, para
 * que la constante de aceleración se fije a partir de números en lugar de
 * suposiciones.
 *
 * Correr: npx tsx src/tools/calibrate.ts
 */

import { CARS, stockBuildOf } from '../core/catalog.ts';
import { simulateRace, type Build } from '../sim/race.js';

function bestTime(carId: string, build: Build, attempts = 20): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < attempts; i++) {
    const r = simulateRace({
      car: CARS.find((c) => c.id === carId)!,
      build,
      seed: 1000 + i,
      kind: 'drag',
    });
    if (r.finished && r.elapsedS < best) best = r.elapsedS;
  }
  return best;
}

console.log('car                        stock     tuned');
for (const c of CARS) {
  const stock = bestTime(c.id, stockBuildOf(c) as Build);
  const tuned = bestTime(c.id, {
    ...(stockBuildOf(c) as Build),
    tires: 'tires_slick',
    carb: 'carb_4b',
    heads: 'heads_finned',
    exhaust: 'exhaust_headers',
  } as Build);
  console.log(
    c.name.padEnd(27),
    (stock === Infinity ? 'DNF' : stock.toFixed(2) + 's').padStart(8),
    (tuned === Infinity ? 'DNF' : tuned.toFixed(2) + 's').padStart(9),
  );
}
