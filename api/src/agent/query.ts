// The model writes a predicate, this runs it, the client renders the matches. The model
// never sees a row, so cost is independent of result size and no value it never saw can
// be miscopied. What it still does is the expansion no filter can: asked for statins it
// emits ["atorvastatin","rosuvastatin",...].
//
// The cost: anything needing it to read a row is unanswerable.

import type { OrderRow, PrescriptionRow } from './tools.ts';

/** All optional, combine for a range. */
export interface NumericPredicate {
  eq?: number;
  lt?: number;
  lte?: number;
  gt?: number;
  gte?: number;
}

export interface PrescriptionQuery {
  /** case-insensitive substrings, matches if any one appears */
  treatmentMatchesAny?: string[];
  patientNameContains?: string;
  state?: string;
  fillsRemaining?: NumericPredicate;
  daysUntilExpiration?: NumericPredicate;
  daysSinceWritten?: NumericPredicate;
  /** only rows with no dispensed fill on record */
  neverFilled?: boolean;
  sortBy?: 'daysUntilExpiration' | 'fillsRemaining' | 'daysSinceWritten' | 'patient';
  sortDir?: 'asc' | 'desc';
}

export interface OrderQuery {
  patientNameContains?: string;
  state?: string;
  /** pharmacy-side state, or 'NONE' for orders with no fulfillment record */
  fulfillmentState?: string;
  daysSinceCreated?: NumericPredicate;
  /** only orders with an unresolved exception */
  hasOpenException?: boolean;
  noPharmacyChosen?: boolean;
  sortBy?: 'daysSinceCreated' | 'patient';
  sortDir?: 'asc' | 'desc';
}

const norm = (v: unknown): string => String(v ?? '').toLowerCase();

function numericHolds(value: number | null | undefined, p?: NumericPredicate): boolean {
  if (!p) return true;
  // null is not zero: a prescription with no expiry date is not "expiring in 30 days".
  if (typeof value !== 'number') return false;
  if (p.eq !== undefined && value !== p.eq) return false;
  if (p.lt !== undefined && !(value < p.lt)) return false;
  if (p.lte !== undefined && !(value <= p.lte)) return false;
  if (p.gt !== undefined && !(value > p.gt)) return false;
  if (p.gte !== undefined && !(value >= p.gte)) return false;
  return true;
}

function sortRows<T>(rows: T[], by: keyof T | undefined, dir: 'asc' | 'desc' = 'asc'): T[] {
  if (!by) return rows;
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[by] as unknown;
    const y = b[by] as unknown;
    // nulls last either way, an unknown is never the most urgent
    if (typeof x !== typeof y) return typeof x === 'number' ? -1 : 1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
    return String(x ?? '').localeCompare(String(y ?? '')) * sign;
  });
}

export function runPrescriptionQuery(
  rows: readonly PrescriptionRow[],
  q: PrescriptionQuery,
): PrescriptionRow[] {
  const inc = (q.treatmentMatchesAny ?? []).map(norm).filter(Boolean);

  const matched = [...rows].filter((r) => {
    const treatment = norm(r.treatment);
    if (inc.length && !inc.some((t) => treatment.includes(t))) return false;
    if (q.patientNameContains && !norm(r.patient).includes(norm(q.patientNameContains))) return false;
    if (q.state && norm(r.state) !== norm(q.state)) return false;
    if (!numericHolds(r.fillsRemaining, q.fillsRemaining)) return false;
    if (!numericHolds(r.daysUntilExpiration, q.daysUntilExpiration)) return false;
    if (!numericHolds(r.daysSinceWritten, q.daysSinceWritten)) return false;
    if (q.neverFilled === true && r.lastFilledAt != null) return false;
    if (q.neverFilled === false && r.lastFilledAt == null) return false;
    return true;
  });

  return sortRows(matched, q.sortBy, q.sortDir);
}

export function runOrderQuery(rows: readonly OrderRow[], q: OrderQuery): OrderRow[] {
  const matched = [...rows].filter((r) => {
    if (q.patientNameContains && !norm(r.patient).includes(norm(q.patientNameContains))) return false;
    if (q.state && norm(r.state) !== norm(q.state)) return false;
    if (q.fulfillmentState) {
      const fs = r.fulfillmentState;
      if (norm(q.fulfillmentState) === 'none') {
        if (fs != null) return false;
      } else if (norm(fs) !== norm(q.fulfillmentState)) return false;
    }
    if (!numericHolds(r.daysSinceCreated, q.daysSinceCreated)) return false;
    if (q.hasOpenException === true && !r.openExceptions.length) return false;
    if (q.hasOpenException === false && r.openExceptions.length) return false;
    if (q.noPharmacyChosen === true && r.pharmacy != null) return false;
    if (q.noPharmacyChosen === false && r.pharmacy == null) return false;
    return true;
  });

  return sortRows(matched, q.sortBy, q.sortDir);
}


// The predicate is model-written JSON and the cast checks nothing at runtime. Unvalidated,
// { lt: "soon" } matches zero rows and reads as a correct empty answer.

const NUMERIC_KEYS = ['eq', 'lt', 'lte', 'gt', 'gte'] as const;

function validateNumeric(field: string, v: unknown, errs: string[]): void {
  if (v === undefined) return;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    errs.push(`${field} must be an object like { lt: 30 }`);
    return;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length === 0) errs.push(`${field} is empty, omit it or give a bound`);
  for (const [k, val] of entries) {
    if (!(NUMERIC_KEYS as readonly string[]).includes(k)) {
      errs.push(`${field}.${k} is not a comparison; use ${NUMERIC_KEYS.join(', ')}`);
    } else if (typeof val !== 'number' || !Number.isFinite(val)) {
      errs.push(`${field}.${k} must be a finite number, got ${JSON.stringify(val)}`);
    }
  }
}

function validateStringArray(field: string, v: unknown, errs: string[]): void {
  if (v === undefined) return;
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    errs.push(`${field} must be an array of strings`);
  } else if (v.length === 0) {
    errs.push(`${field} is empty, omit it rather than passing []`);
  }
}

function validateEnum(field: string, v: unknown, allowed: readonly string[], errs: string[]): void {
  if (v === undefined) return;
  if (typeof v !== 'string' || !allowed.includes(v)) {
    errs.push(`${field} must be one of ${allowed.join(' | ')}, got ${JSON.stringify(v)}`);
  }
}

function validateShared(
  q: Record<string, unknown>,
  known: readonly string[],
  sortable: readonly string[],
  errs: string[],
): void {
  for (const k of Object.keys(q)) {
    if (!known.includes(k)) errs.push(`unknown filter "${k}", supported: ${known.join(', ')}`);
  }
  validateEnum('sortBy', q.sortBy, sortable, errs);
  validateEnum('sortDir', q.sortDir, ['asc', 'desc'], errs);
  for (const b of ['neverFilled', 'hasOpenException', 'noPharmacyChosen']) {
    if (q[b] !== undefined && typeof q[b] !== 'boolean') errs.push(`${b} must be true or false`);
  }
  for (const t of ['patientNameContains', 'state', 'fulfillmentState']) {
    if (q[t] !== undefined && typeof q[t] !== 'string') errs.push(`${t} must be a string`);
  }
}

const RX_KEYS = ['treatmentMatchesAny', 'patientNameContains', 'state',
  'fillsRemaining', 'daysUntilExpiration', 'daysSinceWritten', 'neverFilled', 'sortBy', 'sortDir'] as const;
const RX_SORTABLE = ['daysUntilExpiration', 'fillsRemaining', 'daysSinceWritten', 'patient'] as const;
const ORDER_KEYS = ['patientNameContains', 'state', 'fulfillmentState', 'daysSinceCreated',
  'hasOpenException', 'noPharmacyChosen', 'sortBy', 'sortDir'] as const;
const ORDER_SORTABLE = ['daysSinceCreated', 'patient'] as const;

export function validatePrescriptionQuery(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return ['query must be an object'];
  const q = input as Record<string, unknown>;
  const errs: string[] = [];
  validateShared(q, RX_KEYS, RX_SORTABLE, errs);
  validateStringArray('treatmentMatchesAny', q.treatmentMatchesAny, errs);
  for (const f of ['fillsRemaining', 'daysUntilExpiration', 'daysSinceWritten']) {
    validateNumeric(f, q[f], errs);
  }
  return errs;
}

export function validateOrderQuery(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return ['query must be an object'];
  const q = input as Record<string, unknown>;
  const errs: string[] = [];
  validateShared(q, ORDER_KEYS, ORDER_SORTABLE, errs);
  validateNumeric('daysSinceCreated', q.daysSinceCreated, errs);
  return errs;
}
