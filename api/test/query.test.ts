// The cases where a naive filter quietly gives a wrong clinical answer.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  runPrescriptionQuery,
  runOrderQuery,
  validateOrderQuery,
  validatePrescriptionQuery,
} from '../src/agent/query.ts';
import type { OrderRow, PrescriptionRow } from '../src/agent/tools.ts';

// Typed, not bare literals. These used to drift from the real row shape - a rename in
// tools.ts compiled clean and passed everything here while the engine matched nothing.
const RX: PrescriptionRow[] = [
  {
    id: 'rx_1', patient: 'Priya Raman', patientId: 'pat_1',
    treatment: 'Roszet (Rosuvastatin 10 mg) Oral tablet', state: 'DEPLETED',
    sig: 'Take 1 tablet daily.', daysSupply: 30, fillsAllowed: 1, fillsRemaining: 0,
    daysSinceWritten: 0, daysUntilExpiration: 363, lastFilledAt: null,
  },
  {
    id: 'rx_2', patient: 'Dana Whitfield', patientId: 'pat_2',
    treatment: 'Caduet (Amlodipine 2.5 mg, Atorvastatin 40 mg) Oral', state: 'DEPLETED',
    sig: 'Take 1 tablet daily.', daysSupply: 30, fillsAllowed: 2, fillsRemaining: 2,
    daysSinceWritten: 5, daysUntilExpiration: 20, lastFilledAt: '2026-08-01',
  },
  {
    id: 'rx_3', patient: 'James Okafor', patientId: 'pat_3',
    treatment: 'Metformin 850 mg, Pioglitazone 15 mg Oral tablet', state: 'ACTIVE',
    sig: 'Take 1 tablet daily.', daysSupply: 90, fillsAllowed: 4, fillsRemaining: 4,
    daysSinceWritten: 40, daysUntilExpiration: null, lastFilledAt: null,
  },
];

test('drug-class expansion matches the ingredient inside a combination product', () => {
  const hits = runPrescriptionQuery(RX, {
    treatmentMatchesAny: ['atorvastatin', 'rosuvastatin', 'simvastatin'],
  });
  assert.deepEqual(hits.map((r) => r.id), ['rx_1', 'rx_2']);
});

test('a null numeric never satisfies a comparison', () => {
  // rx_3 has no expiry date, it must not count as "expiring within 30 days"
  const hits = runPrescriptionQuery(RX, { daysUntilExpiration: { lt: 30 } });
  assert.deepEqual(hits.map((r) => r.id), ['rx_2']);
});

test('fillsRemaining eq 0 is distinct from falsy', () => {
  const hits = runPrescriptionQuery(RX, { fillsRemaining: { eq: 0 } });
  assert.deepEqual(hits.map((r) => r.id), ['rx_1']);
});


test('neverFilled distinguishes null from a real fill date', () => {
  assert.deepEqual(runPrescriptionQuery(RX, { neverFilled: true }).map((r) => r.id), ['rx_1', 'rx_3']);
  assert.deepEqual(runPrescriptionQuery(RX, { neverFilled: false }).map((r) => r.id), ['rx_2']);
});

test('nulls sort last even ascending, an unknown is never the most urgent', () => {
  const hits = runPrescriptionQuery(RX, { sortBy: 'daysUntilExpiration', sortDir: 'asc' });
  assert.equal(hits.at(-1)!.id, 'rx_3');
  assert.deepEqual(hits.map((r) => r.id), ['rx_2', 'rx_1', 'rx_3']);
});

test('matching is case-insensitive in both directions', () => {
  assert.equal(runPrescriptionQuery(RX, { treatmentMatchesAny: ['ROSUVASTATIN'] }).length, 1);
  assert.equal(runPrescriptionQuery(RX, { patientNameContains: 'dana' }).length, 1);
});

test('an empty query returns everything rather than nothing', () => {
  assert.equal(runPrescriptionQuery(RX, {}).length, 3);
});

const ORDERS: OrderRow[] = [
  {
    id: 'ord_1', patient: 'A', patientId: 'pat_1', state: 'ROUTING',
    pharmacy: null, fulfillmentState: null, createdAt: '2026-08-09T00:00:00Z',
    daysSinceCreated: 9, openExceptions: [], treatments: ['Roszet'],
  },
  {
    id: 'ord_2', patient: 'B', patientId: 'pat_2', state: 'PLACED',
    pharmacy: 'CVS', fulfillmentState: 'RECEIVED', createdAt: '2026-08-16T00:00:00Z',
    daysSinceCreated: 2, openExceptions: [{ type: 'X', message: 'y' }], treatments: ['Caduet'],
  },
];

test('fulfillmentState NONE selects orders the pharmacy has not acted on', () => {
  assert.deepEqual(runOrderQuery(ORDERS, { fulfillmentState: 'NONE' }).map((r) => r.id), ['ord_1']);
});

test('noPharmacyChosen isolates orders that have gone nowhere', () => {
  assert.deepEqual(runOrderQuery(ORDERS, { noPharmacyChosen: true }).map((r) => r.id), ['ord_1']);
});

test('hasOpenException filters on unresolved problems only', () => {
  assert.deepEqual(runOrderQuery(ORDERS, { hasOpenException: true }).map((r) => r.id), ['ord_2']);
});

// Validation: the one place model output turns into a real query.

test('a malformed numeric bound is rejected, not silently matched to nothing', () => {
  // without validation this returns 0 rows and reads as a correct empty answer
  const errs = validatePrescriptionQuery({ daysUntilExpiration: { lt: 'soon' } });
  assert.equal(errs.length, 1);
  assert.match(errs[0]!, /must be a finite number/);
});

test('an unknown filter is rejected and the error names what is supported', () => {
  const errs = validatePrescriptionQuery({ pharmacyName: 'CVS' });
  assert.match(errs[0]!, /unknown filter "pharmacyName"/);
  assert.match(errs[0]!, /treatmentMatchesAny/);
});

test('an unsortable column is rejected', () => {
  assert.match(validatePrescriptionQuery({ sortBy: 'price' })[0]!, /sortBy must be one of/);
});

test('empty and non-string match arrays are rejected', () => {
  assert.match(validatePrescriptionQuery({ treatmentMatchesAny: [] })[0]!, /is empty/);
  assert.match(
    validatePrescriptionQuery({ treatmentMatchesAny: ['statin', 42] })[0]!,
    /array of strings/,
  );
});

test('a well-formed query passes clean', () => {
  assert.deepEqual(
    validatePrescriptionQuery({ treatmentMatchesAny: ['atorvastatin'], fillsRemaining: { eq: 0 } }),
    [],
  );
  assert.deepEqual(validateOrderQuery({ noPharmacyChosen: true, daysSinceCreated: { gte: 7 } }), []);
});

test('non-objects are rejected rather than crashing', () => {
  for (const bad of [null, 'x', 42, undefined]) {
    assert.equal(validatePrescriptionQuery(bad).length, 1);
  }
});

test('every filter the tool schema advertises is accepted by the validator', () => {
  // catches the schema and validator drifting apart
  assert.deepEqual(
    validatePrescriptionQuery({
      treatmentMatchesAny: ['a'], patientNameContains: 'c',
      state: 'ACTIVE', fillsRemaining: { eq: 0 }, daysUntilExpiration: { lt: 30 },
      daysSinceWritten: { gte: 1 }, neverFilled: true, sortBy: 'patient', sortDir: 'asc',
    }),
    [],
  );
  assert.deepEqual(
    validateOrderQuery({
      patientNameContains: 'a', state: 'ROUTING', fulfillmentState: 'NONE',
      daysSinceCreated: { gt: 3 }, hasOpenException: false, noPharmacyChosen: true,
      sortBy: 'daysSinceCreated', sortDir: 'desc',
    }),
    [],
  );
});
