// Tool-use loop over Photon. The model picks the filter, code runs it, the client
// renders the rows. Nothing here writes, and the M2M token couldn't anyway.

import Anthropic from '@anthropic-ai/sdk';

import { SYSTEM, TOOLS } from './prompt.ts';
import {
  listOrders,
  listPatients,
  listPrescriptions,
  type ToolContext,
} from './tools.ts';
import { agentReasoningParams } from './model.ts';
import {
  runOrderQuery,
  runPrescriptionQuery,
  validateOrderQuery,
  validatePrescriptionQuery,
  type OrderQuery,
  type PrescriptionQuery,
} from './query.ts';
import type { OrderRow, PatientRow, PrescriptionRow } from './tools.ts';

/** Any row a tool can return. Typed so the client payload cannot silently drift. */
type ToolRow = PrescriptionRow | OrderRow | PatientRow;

// The one place rows reach the model. Capped so a broad name search can't put the
// panel back in the prompt.
const PATIENT_RESULT_CAP = 10;

// Don't leave a runaway loop pointed at a clinical API.
const MAX_TOOL_TURNS = 8;
const MAX_TOKENS = 8000;

// find_patients answers "which Maria?" - the model reports matches in its reply, so a
// patient table under it is noise.
export const NOT_RENDERED: ReadonlySet<string> = new Set(['find_patients']);

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  reply: string;
  /** Which Photon org the links point at. One setting, sent with every reply. */
  photonAppUrl: string;
  /** Rows for the client to render. `_source` is the tool name, used to pick a layout. */
  records: Record<string, unknown>[];
  trace: {
    tool: string;
    input: unknown;
    /** ids this call returned, so callers can check nothing was invented */
    ids: string[];
  }[];
}


export async function chat(
  messages: ChatTurn[],
  anthropic: Anthropic,
  ctx: ToolContext,
  model: string,
): Promise<ChatResult> {
  const reasoning = agentReasoningParams(model);

  // Rows the client renders. Nothing on screen has been retyped by a model.
  const rowsById = new Map<string, Record<string, unknown>>();

  const convo: Anthropic.MessageParam[] = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));
  const trace: ChatResult['trace'] = [];

  for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      ...reasoning,
      // Caches tools+system, re-sent every turn. Minimum prefix is 1024 on Sonnet and
      // 4096 on Haiku; ours is ~3.1k, so this does nothing on Haiku. Free when inactive.
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      tools: TOOLS,
      messages: convo,
    } as Anthropic.MessageCreateParamsNonStreaming);


    if (response.stop_reason === 'refusal') {
      return {
        reply: 'That request was declined by safety classifiers.',
        photonAppUrl: ctx.config.appBaseUrl,
        records: [],
        trace,
      };
    }

    convo.push({ role: 'assistant', content: response.content });

    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
    );

    if (toolUses.length === 0) {
      const text = response.content.find((b) => b.type === 'text');
      const reply = text?.type === 'text' ? text.text : '(no response)';
      const records = [...rowsById.values()].filter((r) => !NOT_RENDERED.has(String(r._source)));
      return {
        reply,
        photonAppUrl: ctx.config.appBaseUrl,
        records,
        trace,
      };
    }

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const args = (use.input ?? {}) as Record<string, unknown>;
      try {
        // Counts back to the model, rows to the client. 2000 records produce the same
        // three numbers as two.
        let payload: Record<string, unknown>;
        let matchedRows: readonly ToolRow[] = [];

        switch (use.name) {
          case 'query_prescriptions':
          case 'query_orders': {
            // A bad predicate otherwise fails closed and reports "no matches", which
            // looks exactly like a correct empty result.
            const isRx = use.name === 'query_prescriptions';
            const invalid = isRx ? validatePrescriptionQuery(args) : validateOrderQuery(args);
            if (invalid.length) throw new Error(`Invalid query: ${invalid.join('; ')}`);

            const all = isRx ? await listPrescriptions(ctx, {}) : await listOrders(ctx, {});
            const matched = isRx
              ? runPrescriptionQuery(all as PrescriptionRow[], args as PrescriptionQuery)
              : runOrderQuery(all as OrderRow[], args as OrderQuery);

            matchedRows = matched;
            payload = {
              matched: matched.length,
              totalInPanel: all.length,
              distinctPatients: new Set(matched.map((r) => r.patientId)).size,
              queryApplied: args,
            };
            break;
          }
          case 'find_patients': {
            const all = await listPatients(ctx, { name: args.name as string | undefined });
            const matched = all.slice(0, PATIENT_RESULT_CAP);
            matchedRows = matched;
            payload = {
              matched: all.length,
              patients: matched.map((r) => ({
                id: r.id,
                name: r.name,
                dateOfBirth: r.dateOfBirth,
              })),
            };
            break;
          }
          default:
            throw new Error(`Unknown tool: ${use.name}`);
        }

        for (const row of matchedRows) {
          if (row.id) rowsById.set(row.id, { ...row, _source: use.name });
        }

        trace.push({
          tool: use.name,
          input: args,
          ids: matchedRows.map((r) => String(r.id)).filter(Boolean),
        });
        results.push({
          type: 'tool_result',
          tool_use_id: use.id,
          content: JSON.stringify(payload),
        });
      } catch (err) {
        results.push({
          type: 'tool_result',
          tool_use_id: use.id,
          content: `Error: ${err instanceof Error ? err.message : String(err)}`,
          is_error: true,
        });
      }
    }
    convo.push({ role: 'user', content: results });
  }

  return {
    reply: 'I could not finish that within the tool-call limit.',
    photonAppUrl: ctx.config.appBaseUrl,
    records: [],
    trace,
  };
}
