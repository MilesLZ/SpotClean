// Optional cross-device sync through the tiny worker in /worker. Auth = your Spotify token.
import * as store from './store.js';
import * as auth from './auth.js';
import { Emitter, debounce } from './util.js';

export const sync = new Emitter();
export const status = { state: 'off', rev: 0, error: null, lastOk: 0 };
let timer = null;
let pushing = false;

const url = () => store.get('sync.url').trim().replace(/\/+$/, '');
const setState = (state, error = null) => { status.state = state; status.error = error; if (state === 'ok') status.lastOk = Date.now(); sync.emit('status', status); };

async function call(method, body, query = '') {
  const token = await auth.getToken();
  const res = await fetch(url() + '/state' + query, {
    method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Sync server said ${res.status}`);
  return res.json();
}

function absorb(r) {
  if (r.unchanged) return;
  status.rev = r.rev;
  store.applyRemote(r.doc);
}

export async function pull() {
  if (!url()) return;
  try { absorb(await call('GET', null, `?since=${status.rev}`)); setState('ok'); } catch (e) { setState('error', e.message); }
}

export const push = debounce(async () => {
  if (!url() || pushing) return;
  pushing = true; setState('syncing');
  try { absorb(await call('PUT', { doc: store.getDoc() })); setState('ok'); } catch (e) { setState('error', e.message); }
  pushing = false;
}, 700);

function loop() {
  clearTimeout(timer);
  if (!url()) return;
  timer = setTimeout(async () => { if (!document.hidden) await pull(); loop(); }, store.get('sync.intervalSec') * 1000);
}

export async function start() {
  stop();
  if (!url()) { setState('off'); return; }
  setState('syncing');
  await pull();
  await push.flush();
  loop();
}
export function stop() { clearTimeout(timer); }

store.onChange((keys, meta) => {
  if (meta?.remote) return;
  if (keys.some((k) => k.startsWith('sync.'))) { start(); return; }
  if (url()) push();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && url()) pull(); });
