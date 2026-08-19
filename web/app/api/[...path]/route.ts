import { NextRequest } from 'next/server';

// Not a next.config rewrite: under output:'standalone' those are baked at build time,
// so a runtime API_ORIGIN is silently ignored. A route handler reads env per request.

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  // fetch sets these itself, forwarding the client's values corrupts the body
  'content-length',
  'content-encoding',
  'host',
]);

function forwardableHeaders(source: Headers): Headers {
  const out = new Headers();
  source.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) out.set(key, value);
  });
  return out;
}

function apiOrigin(): string {
  return process.env.API_ORIGIN ?? 'http://localhost:3000';
}

async function proxy(req: NextRequest, path: string[]): Promise<Response> {
  const target = `${apiOrigin()}/api/${path.join('/')}${req.nextUrl.search}`;

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers: forwardableHeaders(req.headers),
      // GET/HEAD can't have a body
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
      // undici needs this when streaming a body
      duplex: 'half',
      redirect: 'manual',
    } as RequestInit & { duplex: 'half' });

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: forwardableHeaders(upstream.headers),
    });
  } catch (err) {
    // 502 not 500 - infra, not a bad request. Name the target so a wrong API_ORIGIN
    // is obvious from the response.
    console.error(`[proxy] ${req.method} ${target} failed:`, err);
    return Response.json(
      {
        error:
          `The assistant API is unreachable at ${apiOrigin()}. ` +
          `Check that the api service is running and API_ORIGIN is correct.`,
      },
      { status: 502 },
    );
  }
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}
export async function POST(req: NextRequest, ctx: Ctx) {
  return proxy(req, (await ctx.params).path);
}

// ~15s for a model-backed answer, the default is too tight
export const maxDuration = 120;
// never cache a clinical answer
export const dynamic = 'force-dynamic';
