# AI Assistant

Ask about a clinic's patient panel in plain language. Built on Photon's Clinical API,
running against a live Neutron sandbox.

## Run it

Requires Node 24+.

```bash
cp .env.example .env    # add ANTHROPIC_API_KEY and Photon M2M client id/secret
npm install
npm run dev             # api on :3000, web on :3001
```

Then open http://localhost:3001

```bash
npm test          # unit tests
npm run typecheck
npm run eval      # assistant evals against live Photon
```

Photon credentials are required. There is no fixture mode: answering questions about a
panel it cannot see would mean inventing patient data, so it exits at startup instead.

## How it works

The model does not read records. It translates a question into a structured filter, code
runs that filter over Photon's data, and the matching rows are rendered in a table
straight from Photon. The model gets back counts only.

That split means cost and context are independent of how many records match, and no value
a clinician reads has passed through a language model. What the model still does is the
part no filter can: asked about a drug class it expands it to the member ingredients,
because Photon stores `Rybelsus (Semaglutide 7 mg)` and no record contains "GLP-1".

Everything is read-only. No tool mutates anything, and a machine-to-machine token carries
no `write:prescription` scope, so the boundary holds on both sides.

```
api/src/agent/prompt.ts   tool schemas and system prompt
api/src/agent/tools.ts    Photon GraphQL, pagination, date maths
api/src/agent/query.ts    the filter engine and its validation
api/src/agent/chat.ts     the tool-use loop
web/                      chat UI
```

*Sandbox patients are synthetic. No real PHI.*
