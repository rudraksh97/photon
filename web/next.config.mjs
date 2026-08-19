import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Next only reads .env from web/, but ours lives at the repo root so both workspaces
// share one file. Load it here (this runs once at server startup) rather than through
// next.config's `env` block, which inlines values at build time - same trap as
// rewrites(), where a runtime value is silently baked in.
try {
  for (const line of readFileSync(join(repoRoot, '.env'), 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (process.env[key] === undefined) process.env[key] = trimmed.slice(eq + 1).trim();
  }
} catch {
  // no .env, rely on the environment
}

export default {
  // Self-contained server, no node_modules install at runtime. outputFileTracingRoot is
  // needed in a workspace or tracing stops at web/ and misses hoisted packages.
  output: 'standalone',
  outputFileTracingRoot: repoRoot,
};
