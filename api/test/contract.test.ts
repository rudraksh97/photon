// api <-> web contract. The packages share no code, and convention already failed once:
// renaming list_* to query_* left the client's column map on the old keys and the table
// silently rendered nothing, with every test passing. Reading client source from a
// server test is ugly and would have caught it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { TOOLS, TOOL_NAMES } from '../src/agent/prompt.ts';
import { NOT_RENDERED } from '../src/agent/chat.ts';

const recordTable = readFileSync(
  new URL('../../web/components/RecordTable.tsx', import.meta.url),
  'utf8',
);

test('TOOL_NAMES matches the tools actually registered with the model', () => {
  assert.deepEqual([...TOOL_NAMES].sort(), TOOLS.map((t) => t.name).sort());
});

test('every tool whose rows render has a column layout in the client', () => {
  const columnKeys = [...recordTable.matchAll(/^ {2}(\w+): \[/gm)].map((m) => m[1]!);
  for (const name of TOOL_NAMES.filter((n) => !NOT_RENDERED.has(n))) {
    assert.ok(
      columnKeys.includes(name),
      `RecordTable has no COLUMNS entry for "${name}", its rows would render blank`,
    );
  }
});

test('every rendered tool maps to a Photon URL path', () => {
  for (const name of TOOL_NAMES.filter((n) => !NOT_RENDERED.has(n))) {
    assert.match(
      recordTable,
      new RegExp(`${name}: '`),
      `RECORD_PATH has no entry for "${name}", its verify links would 404`,
    );
  }
});

test('the record table never returns null for an unknown source', () => {
  // the original bug was a silent `if (!cols) return null`
  assert.ok(
    !/const cols = COLUMNS\[source\];\s*\n\s*if \(!cols\) return null;/.test(recordTable),
    'RecordTable still silently returns null for an unrecognised source',
  );
  assert.match(recordTable, /COLUMNS\[source\]\s*\?\?/);
});
