import assert from 'node:assert/strict';
import { test } from 'node:test';

import { wholeDaysBetween, CITATION_PATTERN } from '../src/agent/tools.ts';

const at = (iso: string) => new Date(iso);

test('counts whole elapsed days', () => {
  assert.equal(wholeDaysBetween(at('2026-08-01T00:00:00Z'), at('2026-08-04T00:00:00Z')), 3);
});

// Floor, not round: "stuck for a day" about a same-day order sends a coordinator
// chasing a patient who hasn't had a chance to respond.
test('floors partial days rather than rounding up', () => {
  assert.equal(wholeDaysBetween(at('2026-08-01T00:00:00Z'), at('2026-08-01T23:59:00Z')), 0);
  assert.equal(wholeDaysBetween(at('2026-08-01T00:00:00Z'), at('2026-08-02T00:01:00Z')), 1);
});

test('future dates come back negative, not clamped', () => {
  // an already-expired script must read negative, not floor to zero and look "due"
  assert.equal(wholeDaysBetween(at('2026-08-10T00:00:00Z'), at('2026-08-01T00:00:00Z')), -9);
});

test('crosses month and year boundaries', () => {
  assert.equal(wholeDaysBetween(at('2026-12-30T00:00:00Z'), at('2027-01-02T00:00:00Z')), 3);
});

test('citation pattern matches only real Photon ids', () => {
  const text =
    'Priya (pat_01M06TTSJVX678TH1K7BYR9935) is on Roszet, rx_01M0B2MS9EKB363PACEASPP5XD. ' +
    'Not an id: pat_short, or the word patient.';
  CITATION_PATTERN.lastIndex = 0;
  const found = text.match(CITATION_PATTERN) ?? [];
  assert.deepEqual(found, [
    'pat_01M06TTSJVX678TH1K7BYR9935',
    'rx_01M0B2MS9EKB363PACEASPP5XD',
  ]);
});

/** Global regex: stale lastIndex silently skips matches. */
test('citation pattern is reusable across calls', () => {
  const one = 'pat_01M06TTSJVX678TH1K7BYR9935';
  CITATION_PATTERN.lastIndex = 0;
  assert.equal((one.match(CITATION_PATTERN) ?? []).length, 1);
  CITATION_PATTERN.lastIndex = 0;
  assert.equal((one.match(CITATION_PATTERN) ?? []).length, 1);
});
