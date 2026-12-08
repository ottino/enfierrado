/**
 * Test helpers.
 *
 * `assert.ok(result.ok)` does not narrow the union type in TypeScript, so
 * every economy call needs a helper that both asserts and unwraps.
 */

import assert from 'node:assert/strict';
import type { EconomyResult } from '../src/economy/rules.ts';

export function unwrap<T>(result: EconomyResult<T>): T {
  if (!result.ok) {
    assert.fail(`expected success, got error: ${result.error}`);
  }
  return result.value;
}

/** Assert the result is a failure and return the message. */
export function expectError<T>(result: EconomyResult<T>): string {
  if (result.ok) {
    assert.fail('expected an error, got success');
  }
  return result.error;
}
