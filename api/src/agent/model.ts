// thinking:{type:'adaptive'} and output_config are Claude 5 only; sending them to a 4.x
// model is a 400. Prefix match on the family, not exact ids, or every snapshot breaks it.
const CLAUDE_5_FAMILY = /^claude-(opus|sonnet|fable)-5/;

export function supportsClaude5Params(model: string): boolean {
  return CLAUDE_5_FAMILY.test(model);
}

// Neither field for 4.x, not downgraded versions.
export function agentReasoningParams(model: string): Record<string, unknown> {
  return supportsClaude5Params(model)
    ? { thinking: { type: 'adaptive' }, output_config: { effort: 'medium' } }
    : {};
}
