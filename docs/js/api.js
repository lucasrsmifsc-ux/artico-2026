// Chamadas ao Supabase: duas funções RPC, sem biblioteca.
// A chave publicável vai só no cabeçalho `apikey`.

export function makeApi(config, fetchImpl = (...a) => globalThis.fetch(...a)) {
  async function rpc(name, body) {
    const res = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: config.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) {
      const err = new Error(`http_${res.status}`);
      err.http = res.status;
      throw err;
    }
    return res.json();
  }
  return {
    pull: (token, since) => rpc('artico_pull', { p_trip: config.tripId, p_token: token, p_since: since }),
    push: (token, docs) => rpc('artico_push', { p_trip: config.tripId, p_token: token, p_docs: docs }),
  };
}
