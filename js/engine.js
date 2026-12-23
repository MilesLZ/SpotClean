// Flight (continuous maybe-mode) and Taster (one-song maybe-mode).
// Flow per song: seek -> play snippet -> ... -> pause -> decision window -> outcome.
// Driven by tick() (call every ~250ms); all timing derives from player.position() and the injected clock.
import * as store from './store.js';
import * as P from './player.js';
import * as L from './library.js';
import * as A from './actions.js';
import { Emitter, clock, clamp } from './util.js';

export const engine = new Emitter();

export const s = {
  mode: 'off',      // off | flight | taster
  phase: 'idle',    // idle | seeking | snippet | decision | advancing | full
  trackId: null, plan: [], idx: 0, deadline: 0, origin: 0, lastDone: null, token: 0,
};

const cfg = (mode) => {
  const p = mode === 'taster' && !store.get('taster.useFlight') ? 'taster' : 'flight';
  return {
    snippets: store.get(`${p}.snippets`), decisionSec: store.get(`${p}.decisionSec`),
    onTimeout: store.get(`${p}.onTimeout`), afterKeep: store.get(`${p}.afterKeep`),
    resumeFrom: store.get('taster.resumeFrom'),
  };
};

export function buildPlan(durationMs, snippets) {
  return snippets.map((sn) => {
    const len = Math.min(sn.len * 1000, durationMs);
    const start = clamp(Math.round((sn.at / 100) * durationMs), 0, Math.max(0, durationMs - len - 500));
    return { startMs: start, endMs: Math.min(start + len, durationMs - 300) };
  });
}

const set = (patch) => {
  Object.assign(s, patch);
  A.ctx.session = s.mode !== 'off' && ['seeking', 'snippet', 'decision'].includes(s.phase);
  engine.emit('change', s);
};
const live = (token) => token === s.token && s.mode !== 'off';

export function start(mode) {
  s.token++;
  set({ mode, phase: 'idle', trackId: null, plan: [], idx: 0, lastDone: null });
  P.setEngineActive(true);
  if (mode === 'taster') s.origin = P.position();
  tick();
}

export function stop() {
  s.token++;
  P.setEngineActive(false);
  set({ mode: 'off', phase: 'idle', trackId: null, plan: [], idx: 0, deadline: 0 });
}

export const startTaster = () => {
  const t = P.state.track;
  if (!t) return false;
  if (s.mode === 'flight') { replay(); return true; }
  start('taster');
  return true;
};

async function begin(track) {
  const token = ++s.token;
  const c = cfg(s.mode);
  if (s.mode === 'flight') {
    const skipLiked = store.get('flight.skipLiked');
    if (skipLiked && (await L.loadLiked(track))) return advance('known');
    if (!live(token)) return;
    if (store.get('flight.skipInPlaylists') && L.membership(track.id).length) return advance('known');
  }
  const plan = buildPlan(track.duration_ms, c.snippets);
  if (!plan.length) { set({ trackId: track.id, plan, phase: 'decision', deadline: 0 }); return; }
  set({ trackId: track.id, plan, idx: 0 });
  await startSnippet(0, token);
}

async function startSnippet(i, token) {
  set({ idx: i, phase: 'seeking' });
  try {
    await P.seek(s.plan[i].startMs);
    if (!live(token)) return;
    if (!P.state.isPlaying && (i > 0 || s.mode === 'taster' || store.get('flight.autoPlay'))) await P.play();
    if (!live(token)) return;
    set({ phase: 'snippet' });
  } catch (e) {
    console.warn('engine seek failed', e);
    if (live(token)) set({ phase: 'idle' });
  }
}

async function finishSnippets(token) {
  set({ phase: 'decision', deadline: 0 });
  try { await P.pause(); } catch { /* ignore */ }
  if (!live(token)) return;
  const sec = cfg(s.mode).decisionSec;
  set({ deadline: sec > 0 ? clock.now() + sec * 1000 : 0 });
}

export async function advance(reason) {
  const token = s.token;
  if (s.mode === 'taster') { stop(); await P.next(); return; }
  set({ phase: 'advancing', lastDone: P.state.track?.id ?? s.trackId });
  try {
    await P.next();
    if (!live(token)) return;
    if (!P.state.isPlaying) await P.play();
  } catch (e) { console.warn('advance failed', e); }
}

export async function resume() {
  const track = P.state.track;
  const c = cfg('taster');
  const pos = c.resumeFrom === 'start' ? 0 : c.resumeFrom === 'here' ? s.plan[s.plan.length - 1]?.endMs ?? 0 : s.origin;
  stop();
  if (track) { await P.seek(pos); await P.play(); }
}

export async function full() {
  const token = s.token;
  if (s.mode === 'taster') { await resume(); return; }
  set({ phase: 'full', lastDone: s.trackId });
  await P.seek(0);
  if (live(token)) await P.play();
}

export async function replay() {
  const t = P.state.track;
  if (t && s.mode !== 'off') await begin(t);
}

async function timeout() {
  const token = s.token;
  const c = cfg(s.mode);
  set({ deadline: 0 });
  switch (c.onTimeout) {
    // the 'done' listener below performs the follow-up (advance / afterPositive)
    case 'banish': await A.banish(); break;
    case 'keep': await A.keep(); break;
    case 'resume': await resume(); break;
    case 'pause': break;
    default: await advance('timeout');
  }
}

async function afterPositive() {
  const c = cfg(s.mode);
  if (c.afterKeep === 'full' && s.mode === 'flight') return full();
  if (s.mode === 'taster' && c.afterKeep === 'resume') return resume();
  return advance('positive');
}

// Outcomes coming from the user's own buttons / keys while a session is running.
A.actions.on('done', (type) => {
  if (s.mode === 'off' || !['snippet', 'decision', 'seeking'].includes(s.phase)) return;
  if (type === 'keep' || type === 'enlist') afterPositive();
  else if (type === 'banish') advance('banish');
});

let ticking = false;
export async function tick() {
  if (s.mode === 'off' || ticking) return;
  ticking = true;
  try {
    const t = P.state.track;
    if (!t) return;
    const token = s.token;
    if (s.phase === 'idle' || (s.trackId && t.id !== s.trackId)) {
      if (s.phase === 'advancing' && t.id === s.lastDone) return;
      if (s.phase === 'full' && t.id === s.lastDone) return;
      if (s.mode === 'taster' && s.trackId) { stop(); return; }   // taster is for that one song only
      if (s.phase === 'idle' || s.trackId !== t.id) { await begin(t); return; }
    }
    if (s.phase === 'advancing' && t.id !== s.lastDone) { await begin(t); return; }
    if (s.phase === 'snippet') {
      const sn = s.plan[s.idx];
      if (P.state.isPlaying && P.position() >= sn.endMs) {
        if (s.idx + 1 < s.plan.length) await startSnippet(s.idx + 1, token);
        else await finishSnippets(token);
      }
    } else if (s.phase === 'decision' && s.deadline && clock.now() >= s.deadline) {
      await timeout();
    } else if (s.phase === 'full' && s.trackId !== t.id) {
      await begin(t);
    }
  } finally { ticking = false; }
}

export const decisionLeftMs = () => (s.phase === 'decision' && s.deadline ? Math.max(0, s.deadline - clock.now()) : null);
