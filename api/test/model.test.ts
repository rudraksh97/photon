// Gets the request shape wrong and every question 400s, so worth the twelve lines.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { supportsClaude5Params, agentReasoningParams } from '../src/agent/model.ts';

test('Claude 5 models accept the Claude 5 parameters', () => {
  for (const m of ['claude-opus-5', 'claude-sonnet-5', 'claude-fable-5']) {
    assert.equal(supportsClaude5Params(m), true, m);
  }
});

test('dated Claude 5 snapshots still match on family, not exact id', () => {
  assert.equal(supportsClaude5Params('claude-sonnet-5-20260101'), true);
});

test('4.x models do not accept them', () => {
  for (const m of ['claude-haiku-4-5-20251001', 'claude-3-5-haiku-20241022']) {
    assert.equal(supportsClaude5Params(m), false, m);
  }
});

test('haiku-4-5 is not matched by the "-5" family pattern', () => {
  // /-5/ matches this, which is the bug
  assert.equal(supportsClaude5Params('claude-haiku-4-5-20251001'), false);
});

test('reasoning params are omitted entirely for non-Claude-5, not downgraded', () => {
  assert.deepEqual(agentReasoningParams('claude-haiku-4-5-20251001'), {});
});

test('reasoning params are present for Claude 5', () => {
  assert.deepEqual(agentReasoningParams('claude-opus-5'), {
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
  });
});
