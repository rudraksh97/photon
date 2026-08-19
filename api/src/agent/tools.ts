// Photon returns a lot per prescription but only lets you filter four ways:
//
//   PrescriptionFilter: state, patientId, patientName, prescriberId
//   OrderFilter:        patientId, patientName, state
//   PatientFilter:      name
//
// Nothing for treatment, dates, fillsRemaining or pharmacy. So anything real means
// fetch everything, paginate, join, compute.
//
// All the date maths happens here and comes back as plain integers. Getting "expires
// in 43 days" wrong is a bug, not a judgement call, so the model doesn't do it.

import type { PhotonConfig } from '../photon/auth.ts';

const PAGE_SIZE = 25; // more than this and Photon returns INVALID_PAGE_SIZE
const MAX_PAGES = 40;

export interface ToolContext {
  config: PhotonConfig;
  token: () => Promise<string>;
}

async function gql<T>(ctx: ToolContext, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(ctx.config.graphqlUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.token()}` },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Photon GraphQL ${res.status}: ${text.slice(0, 300)}`);
  const body = JSON.parse(text) as { data?: T; errors?: { message: string }[] };
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
  if (!body.data) throw new Error('Photon returned no data');
  return body.data;
}

const DAY_MS = 86_400_000;

// Floor, not round. Something written 23 hours ago should say 0 days, not 1 - nobody
// wants to read "1 day" about something that happened this morning.
export const wholeDaysBetween = (from: Date, to: Date): number =>
  Math.floor((to.getTime() - from.getTime()) / DAY_MS);

const PRESCRIPTION_FIELDS = `
  id state writtenAt expirationDate daysSupply fillsAllowed fillsRemaining instructions
  treatment { name }
  patient { id name { full } }
  fills { filledAt }
`;

// Without this you silently get page 1 and answer confidently on a fifth of the data.
async function paginate<T extends { id: string }>(
  ctx: ToolContext,
  query: string,
  variables: Record<string, unknown>,
  key: string,
): Promise<T[]> {
  const all: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await gql<Record<string, T[]>>(ctx, query, { ...variables, first: PAGE_SIZE, after });
    const batch = data[key] ?? [];
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    const last = batch[batch.length - 1];
    if (!last?.id || last.id === after) break; // cursor stalled, don't spin
    after = last.id;
  }
  return all;
}

export interface PrescriptionRow {
  id: string;
  patient: string;
  patientId: string;
  treatment: string;
  state: string;
  sig: string;
  daysSupply: number | null;
  fillsAllowed: number | null;
  fillsRemaining: number | null;
  // derived here, not by the model
  daysSinceWritten: number;
  daysUntilExpiration: number | null;
  lastFilledAt: string | null;
}

export async function listPrescriptions(
  ctx: ToolContext,
  args: { state?: string; patientName?: string },
  now: Date = new Date(),
): Promise<PrescriptionRow[]> {
  const filter: Record<string, unknown> = {};
  if (args.state) filter.state = args.state;
  if (args.patientName) filter.patientName = args.patientName;

  const rows = await paginate<any>(
    ctx,
    `query P($filter: PrescriptionFilter, $first: Int, $after: ID) {
       prescriptions(filter: $filter, first: $first, after: $after) { ${PRESCRIPTION_FIELDS} }
     }`,
    { filter: Object.keys(filter).length ? filter : undefined },
    'prescriptions',
  );

  return rows.map((p) => {
    const filled = (p.fills ?? [])
      .map((f: any) => f.filledAt)
      .filter(Boolean)
      .sort()
      .at(-1) as string | undefined;
    return {
      id: p.id,
      patient: p.patient?.name?.full ?? 'unknown',
      patientId: p.patient?.id ?? '',
      treatment: p.treatment?.name ?? 'unknown',
      state: p.state,
      sig: p.instructions ?? '',
      daysSupply: p.daysSupply ?? null,
      fillsAllowed: p.fillsAllowed ?? null,
      fillsRemaining: p.fillsRemaining ?? null,
      daysSinceWritten: wholeDaysBetween(new Date(p.writtenAt), now),
      daysUntilExpiration: p.expirationDate
        ? wholeDaysBetween(now, new Date(p.expirationDate))
        : null,
      lastFilledAt: filled ?? null,
    };
  });
}

export interface OrderRow {
  id: string;
  patient: string;
  patientId: string;
  state: string;
  pharmacy: string | null;
  fulfillmentState: string | null;
  createdAt: string;
  daysSinceCreated: number;
  openExceptions: { type: string; message: string }[];
  treatments: string[];
}

export async function listOrders(
  ctx: ToolContext,
  args: { state?: string; patientName?: string },
  now: Date = new Date(),
): Promise<OrderRow[]> {
  const filter: Record<string, unknown> = {};
  if (args.state) filter.state = args.state;
  if (args.patientName) filter.patientName = args.patientName;

  const rows = await paginate<any>(
    ctx,
    `query O($filter: OrderFilter, $first: Int, $after: ID) {
       orders(filter: $filter, first: $first, after: $after) {
         id state createdAt
         patient { id name { full } }
         pharmacy { id name }
         fulfillment { type state }
         exceptions { type message resolvedAt }
         fills { treatment { name } }
       }
     }`,
    { filter: Object.keys(filter).length ? filter : undefined },
    'orders',
  );

  return rows.map((o) => ({
    id: o.id,
    patient: o.patient?.name?.full ?? 'unknown',
    patientId: o.patient?.id ?? '',
    state: o.state,
    pharmacy: o.pharmacy?.name ?? null,
    fulfillmentState: o.fulfillment?.state ?? null,
    createdAt: o.createdAt,
    daysSinceCreated: wholeDaysBetween(new Date(o.createdAt), now),
    openExceptions: (o.exceptions ?? [])
      .filter((e: any) => e && !e.resolvedAt)
      .map((e: any) => ({ type: e.type, message: e.message })),
    treatments: [...new Set((o.fills ?? []).map((f: any) => f.treatment?.name).filter(Boolean))] as string[],
  }));
}

export interface PatientRow {
  id: string;
  name: string;
  dateOfBirth: string;
  phone: string | null;
}

export async function listPatients(
  ctx: ToolContext,
  args: { name?: string },
): Promise<PatientRow[]> {
  const rows = await paginate<any>(
    ctx,
    `query Pt($filter: PatientFilter, $first: Int, $after: ID) {
       patients(filter: $filter, first: $first, after: $after) {
         id name { full } dateOfBirth phone
       }
     }`,
    { filter: args.name ? { name: args.name } : undefined },
    'patients',
  );
  return rows.map((p) => ({
    id: p.id,
    name: p.name?.full ?? p.id,
    dateOfBirth: p.dateOfBirth,
    phone: p.phone ?? null,
  }));
}


// What counts as a citable Photon id. The URL each prefix maps to lives in
// web/lib/citations and only there. The evals use this to check nothing was invented.
export const CITATION_PATTERN = /\b(pat|rx|ord)_[A-Z0-9]{20,}\b/g;
