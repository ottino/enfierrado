/**
 * Helpers de tests.
 *
 * `assert.ok(result.ok)` no achica el tipo unión en TypeScript, así que cada
 * llamada de economía necesita un helper que aserte y desenvuelva.
 */

import assert from 'node:assert/strict';
import type { EconomyResult } from '../src/economy/rules.ts';

export function unwrap<T>(result: EconomyResult<T>): T {
  if (!result.ok) {
    assert.fail(`expected success, got error: ${result.error}`);
  }
  return result.value;
}

/** Asertá que el resultado es un error y devolvé el mensaje. */
export function expectError<T>(result: EconomyResult<T>): string {
  if (result.ok) {
    assert.fail('expected an error, got success');
  }
  return result.error;
}
