import { readFileSync } from 'node:fs';
import type { PhotonConfig } from './photon/auth.ts';

// .env is at the repo root, shared by both workspaces. Resolve from this module, not
// cwd, or it breaks depending where you start from.
function loadDotEnv(): void {
  try {
    const raw = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (process.env[key] === undefined) process.env[key] = trimmed.slice(eq + 1).trim();
    }
  } catch {
    // no .env, just use the environment
  }
}

loadDotEnv();

const env = (key: string, fallback = ''): string => process.env[key]?.trim() || fallback;

function fatal(message: string, fix: string): never {
  console.error(`\n  Configuration error: ${message}`);
  console.error(`  → ${fix}\n`);
  process.exit(1);
}

// No fixture mode on purpose: without a panel we'd be inventing patient data.
for (const required of ['PHOTON_CLIENT_ID', 'PHOTON_CLIENT_SECRET']) {
  if (!env(required)) {
    fatal(
      `${required} is not set.`,
      `Add ${required} to .env (Machine-to-Machine app, not the SPA credentials).`,
    );
  }
}

// Prompt cache minimum is 1024 on Sonnet, 4096 on Haiku. Ours is ~3.1k, so Haiku
// re-pays for the prefix every loop turn.
const DEFAULT_MODEL = 'claude-sonnet-5';

export const config = {
  port: Number(env('PORT', '3000')),
  anthropicApiKey: env('ANTHROPIC_API_KEY'),
  anthropicModel: env('ANTHROPIC_MODEL', DEFAULT_MODEL),
  // separate so the judge needn't share the blind spots of the model under test
  anthropicJudgeModel: env('ANTHROPIC_JUDGE_MODEL', DEFAULT_MODEL),
  photon: {
    graphqlUrl: env('PHOTON_GRAPHQL_URL', 'https://api.neutron.health/graphql'),
    authDomain: env('PHOTON_AUTH_DOMAIN', 'https://auth.neutron.health'),
    audience: env('PHOTON_AUDIENCE', 'https://api.neutron.health'),
    clientId: env('PHOTON_CLIENT_ID'),
    clientSecret: env('PHOTON_CLIENT_SECRET'),
    appBaseUrl: env('PHOTON_APP_BASE_URL', 'https://app.neutron.health'), // app.photon.health in prod
  } satisfies PhotonConfig,
} as const;
