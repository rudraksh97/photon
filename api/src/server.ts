import express from 'express';
import Anthropic from '@anthropic-ai/sdk';

import { config } from './config.ts';
import { createTokenProvider } from './photon/auth.ts';
import { chat, type ChatTurn } from './agent/chat.ts';

const app = express();
app.use(express.json({ limit: '256kb' }));

const anthropic = config.anthropicApiKey
  ? new Anthropic({ apiKey: config.anthropicApiKey })
  : new Anthropic();

const toolCtx = { config: config.photon, token: createTokenProvider(config.photon) };

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, photonOrigin: config.photon.appBaseUrl });
});

// Reject oversized histories before we pay for a model call.
const MAX_TURNS = 40;

app.post('/api/chat', async (req, res) => {
  const body = req.body as { messages?: ChatTurn[] };

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return res.status(400).json({ error: 'messages must be a non-empty array' });
  }
  if (body.messages.length > MAX_TURNS) {
    return res.status(400).json({ error: `conversation exceeds ${MAX_TURNS} turns` });
  }
  for (const m of body.messages) {
    if ((m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') {
      return res.status(400).json({ error: 'each message needs a role and string content' });
    }
  }

  try {
    res.json(await chat(body.messages, anthropic, toolCtx, config.anthropicModel));
  } catch (err) {
    // May contain Photon detail that's useful to a dev and meaningless to a clinician,
    // so the client renders it as an error, not an answer.
    console.error('[chat] failed:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.listen(config.port, () => {
  console.log(`\n  AI Assistant API on http://localhost:${config.port}`);
  console.log(`  Photon org: ${config.photon.appBaseUrl}`);
  if (!config.anthropicApiKey) {
    console.log('  No ANTHROPIC_API_KEY, relying on ambient credentials.');
  }
  console.log('');
});
