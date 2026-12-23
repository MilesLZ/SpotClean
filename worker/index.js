// SpotClean sync worker (Cloudflare Workers + one Durable Object per Spotify user).
// Auth: the client sends its Spotify access token; we ask Spotify who it is, and key storage on that id.
import { mergeDocs, pruneTombstones } from '../js/merge.js';

const cors = (env, req) => ({
  'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || req.headers.get('Origin') || '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Vary': 'Origin',
});
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const idCache = new Map(); // token -> {id, exp}
async function userId(token) {
  const hit = idCache.get(token);
  if (hit && hit.exp > Date.now()) return hit.id;
  const r = await fetch('https://api.spotify.com/v1/me', { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const id = (await r.json()).id;
  idCache.set(token, { id, exp: Date.now() + 5 * 60e3 });
  return id;
}

export default {
  async fetch(req, env) {
    const h = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!token) return json({ error: 'missing token' }, 401, h);
    const id = await userId(token);
    if (!id) return json({ error: 'bad token' }, 401, h);
    const stub = env.SYNC.get(env.SYNC.idFromName(id));
    const res = await stub.fetch(req);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  },
};

export class SyncDoc {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const url = new URL(req.url);
    let doc = (await this.state.storage.get('doc')) || {};
    let rev = (await this.state.storage.get('rev')) || 0;
    if (req.method === 'PUT') {
      const body = await req.json();
      const { doc: merged, changed } = mergeDocs(doc, body.doc || {});
      pruneTombstones(merged, Date.now());
      if (changed.length) {
        doc = merged; rev++;
        await this.state.storage.put({ doc, rev });
      }
      return json({ doc, rev }, 200);
    }
    if (Number(url.searchParams.get('since')) === rev && rev > 0) return json({ unchanged: true, rev }, 200);
    return json({ doc, rev }, 200);
  }
}
