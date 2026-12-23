// In-memory Spotify simulator: used by node tests (via fake fetch) and by the browser smoke test (via route interception).
export function createSim({ now = () => Date.now(), legacy = false, trackCount = 8, durationMs = 200000 } = {}) {
  const colors = ['1d3fbb', '0b9a94', 'ff4d9d', 'ff9d1c'];
  const art = (i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><defs><linearGradient id='g'><stop offset='0' stop-color='%23${colors[i % 4]}'/><stop offset='1' stop-color='%23${colors[(i + 2) % 4]}'/></linearGradient></defs><rect width='300' height='300' fill='url(%23g)'/><circle cx='150' cy='150' r='80' fill='%23f4ecd5'/></svg>`).replace(/%2523/g, '%23')}`;
  const names = ['Moonlit Azulejo', 'Tram 28', 'Saudade Static', 'Fado Futurismo', 'Pastel de Nata', 'Alfama Rain', 'Cobalt Hours', 'Last Ferry to Cacilhas'];
  const tracks = Array.from({ length: trackCount }, (_, i) => ({
    id: `t${i}`, uri: `spotify:track:t${i}`, type: 'track', name: names[i % names.length] + (i >= names.length ? ` ${i}` : ''),
    artists: [{ name: ['Lisboa Trio', 'Maré Alta', 'Os Azulejos'][i % 3] }], duration_ms: durationMs,
    album: { name: 'Album ' + i, images: [{ url: art(i) }, { url: art(i) }] },
  }));
  const s = {
    queue: tracks.map((t) => t.id), idx: 0, playing: true, pos: 0, t0: now(), shuffle: false, repeat: 'off', log: [],
    playlists: [
      { id: 'p1', name: 'Discover Weekly Keepers', owner: { id: 'me' }, tracks: new Set(['t0', 't3']) },
      { id: 'p2', name: 'Late Night Fado', owner: { id: 'me' }, tracks: new Set(['t0', 't1']) },
      { id: 'p3', name: 'Gym', owner: { id: 'me' }, tracks: new Set(['t2']) },
      { id: 'p4', name: 'Road Trip', owner: { id: 'me' }, tracks: new Set([]) },
      { id: 'p5', name: 'Friend’s Collab', owner: { id: 'friend' }, collaborative: true, tracks: new Set(['t0']) },
      { id: 'p6', name: 'Spotify Mix (read-only)', owner: { id: 'spotify' }, tracks: new Set(['t0']) },
    ],
    liked: new Set(['t5']),
  };
  s.snap = Object.fromEntries(s.playlists.map((p) => [p.id, 's1']));
  const cur = () => tracks.find((t) => t.id === s.queue[s.idx]);
  const position = () => Math.min(durationMs, s.playing ? s.pos + (now() - s.t0) : s.pos);
  const setPos = (p) => { s.pos = p; s.t0 = now(); };
  const freeze = () => { s.pos = position(); s.t0 = now(); };
  const bump = (p) => { s.snap[p.id] = 's' + (Number(s.snap[p.id].slice(1)) + 1); return s.snap[p.id]; };
  const advanceIfEnded = () => { if (s.playing && position() >= durationMs) { s.idx = (s.idx + 1) % s.queue.length; setPos(0); } };

  function handle(method, path, q, body) {
    advanceIfEnded();
    const log = (...a) => s.log.push([now(), method, path, ...a]);
    let m;
    if (path === '/me') return [200, { id: 'me', display_name: 'Tester' }];
    if (path === '/me/player' && method === 'GET') {
      const t = cur();
      return [200, { device: { id: 'd1', name: 'Sim Phone', type: 'Smartphone', is_active: true }, is_playing: s.playing, progress_ms: Math.round(position()),
        shuffle_state: s.shuffle, repeat_state: s.repeat, item: t, context: { uri: 'spotify:playlist:p1', type: 'playlist' } }];
    }
    if (path === '/me/player' && method === 'PUT') return [204];
    if (path === '/me/player/devices') return [200, { devices: [{ id: 'd1', name: 'Sim Phone', type: 'Smartphone', is_active: true }, { id: 'd2', name: 'Sim Laptop', type: 'Computer', is_active: false }] }];
    if (path === '/me/player/play') {
      log(JSON.stringify(body || {}));
      if (body?.uris || body?.offset) {
        const id = (body.offset?.uri || body.uris[0]).split(':').pop();
        const i = s.queue.indexOf(id); if (i >= 0) s.idx = i;
        setPos(body.position_ms || 0);
      } else freeze();
      s.playing = true; s.t0 = now(); return [204];
    }
    if (path === '/me/player/pause') { freeze(); s.playing = false; log(); return [204]; }
    if (path === '/me/player/next') { s.idx = (s.idx + 1) % s.queue.length; setPos(0); s.playing = true; log('->' + s.queue[s.idx]); return [204]; }
    if (path === '/me/player/previous') { s.idx = (s.idx - 1 + s.queue.length) % s.queue.length; setPos(0); return [204]; }
    if (path === '/me/player/seek') { log(q.position_ms); setPos(Number(q.position_ms)); return [204]; }
    if (path === '/me/player/shuffle') { s.shuffle = q.state === 'true'; return [204]; }
    if (path === '/me/player/repeat') { s.repeat = q.state; return [204]; }
    if (path === '/me/playlists') {
      return [200, { next: null, items: s.playlists.map((p) => ({ id: p.id, name: p.name, owner: p.owner, collaborative: !!p.collaborative, snapshot_id: s.snap[p.id], tracks: { total: p.tracks.size }, images: [] })) }];
    }
    if ((m = path.match(/^\/playlists\/(\w+)\/(items|tracks)$/))) {
      const p = s.playlists.find((x) => x.id === m[1]);
      if (!p) return [404, { error: { message: 'no playlist' } }];
      if (legacy && m[2] === 'items') return [404, { error: { message: 'Not found' } }];
      if (!legacy && m[2] === 'tracks') return [404, { error: { message: 'Not found' } }];
      if (method === 'GET') return [200, { total: p.tracks.size, next: null, items: [...p.tracks].map((id) => ({ [legacy ? 'track' : 'item']: tracks.find((t) => t.id === id) })) }];
      if (method === 'POST') { body.uris.forEach((u) => p.tracks.add(u.split(':').pop())); log(m[1], 'add'); return [200, { snapshot_id: bump(p) }]; }
      if (method === 'DELETE') { (body.items || body.tracks).forEach((x) => p.tracks.delete(x.uri.split(':').pop())); log(m[1], 'del'); return [200, { snapshot_id: bump(p) }]; }
    }
    if (path === '/me/library' || path === '/me/tracks') {
      if (legacy && path === '/me/library') return [404, { error: { message: 'nf' } }];
      if (!legacy && path === '/me/tracks') return [404, { error: { message: 'nf' } }];
      const id = (q.uris || q.ids).split(':').pop();
      if (method === 'PUT') { s.liked.add(id); log('like', id); } else { s.liked.delete(id); log('unlike', id); }
      return [200, {}];
    }
    if (path === '/me/library/contains' || path === '/me/tracks/contains') {
      if (legacy && path === '/me/library/contains') return [404, { error: { message: 'nf' } }];
      return [200, [s.liked.has((q.uris || q.ids).split(':').pop())]];
    }
    return [404, { error: { message: 'sim: unhandled ' + method + ' ' + path } }];
  }

  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const [status, body] = handle((init.method || 'GET').toUpperCase(), u.pathname.replace(/^\/v1/, ''), Object.fromEntries(u.searchParams), init.body ? JSON.parse(init.body) : undefined);
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { state: s, tracks, handle, fetch, position, cur };
}
