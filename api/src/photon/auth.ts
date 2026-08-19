// Cached token provider. Re-authenticating on every tool call would roughly triple
// the latency of a question, so hold it until just before expiry.

/** How to reach one Photon org. */
export interface PhotonConfig {
  graphqlUrl: string;
  authDomain: string;
  audience: string;
  clientId: string;
  clientSecret: string;
  /** Clinical App origin, used to build record links. */
  appBaseUrl: string;
}

export function createTokenProvider(config: PhotonConfig): () => Promise<string> {
  let cached: { value: string; expiresAt: number } | null = null;

  return async function token(): Promise<string> {
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value; // 60s slack

    const res = await fetch(`${config.authDomain}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        audience: config.audience,
        grant_type: 'client_credentials',
      }),
    });
    if (!res.ok) {
      throw new Error(`Photon auth failed (${res.status}): ${await res.text()}`);
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    cached = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return cached.value;
  };
}
