// Playback state: polled from Spotify, interpolated locally between polls.
import * as sp from './spotify.js';
import * as store from './store.js';
import { Emitter, clock, clamp, sleep } from './util.js';

export const player = new Emitter();
export const state = {
  track: null, isPlaying: false, progressMs: 0, at: 0, shuffle: false, repeat: 'off',
  device: null, context: null, active: false, error: null, fetchedAt: 0,
};

let seekGuard = null; // { id, pos, until }
let engineActive = false;
let polling = false;
let timer = null;

export const setEngineActive = (v) => { engineActive = v; };

export function position() {
  const t = state.track;
  if (!t) return 0;
  const adv = state.isPlaying ? clock.now() - state.at : 0;
  return clamp(state.progressMs + adv, 0, t.duration_ms || Infinity);
}

function normalize(p) {
  if (!p || !p.item) return { empty: true, device: p?.device || null };
  return {
    track: p.item, isPlaying: !!p.is_playing, progressMs: p.progress_ms || 0, shuffle: !!p.shuffle_state,
    repeat: p.repeat_state || 'off', device: p.device || null, context: p.context || null,
  };
}

export async function refresh() {
  try {
    const raw = await sp.getPlayback();
    const n = normalize(raw);
    const prevId = state.track?.id;
    const now = clock.now();
    state.error = null;
    if (n.empty) {
      Object.assign(state, { track: null, isPlaying: false, active: false, device: n.device, context: null, at: now, fetchedAt: now });
    } else {
      let progress = n.progressMs;
      if (seekGuard && now < seekGuard.until && seekGuard.id === n.track.id && Math.abs(progress - seekGuard.pos) > 2500) {
        progress = position(); // stale poll right after a seek: keep our estimate
      } else if (seekGuard && now >= seekGuard.until) seekGuard = null;
      Object.assign(state, { ...n, progressMs: progress, active: true, at: now, fetchedAt: now });
    }
    if (state.track?.id !== prevId) player.emit('track', state.track, prevId);
    player.emit('change', state);
  } catch (e) {
    state.error = e;
    player.emit('error', e);
  }
}

const interval = () => store.get(engineActive ? 'playback.pollEngineMs' : 'playback.pollMs');
function loop() {
  clearTimeout(timer);
  if (!polling) return;
  timer = setTimeout(async () => {
    if (!document.hidden || engineActive) await refresh();
    loop();
  }, interval());
}
export function startPolling() { if (polling) return; polling = true; refresh().then(loop); }
export function stopPolling() { polling = false; clearTimeout(timer); }
document.addEventListener('visibilitychange', () => { if (polling && !document.hidden) refresh(); });

const settle = (ms = 350) => sleep(ms).then(refresh);

async function cmd(fn, optimistic) {
  if (optimistic) { optimistic(); player.emit('change', state); }
  try { await fn(); } catch (e) { player.emit('error', e); await refresh(); throw e; }
  settle();
}

export const play = () => cmd(() => sp.play(), () => { state.progressMs = position(); state.at = clock.now(); state.isPlaying = true; });
export const pause = () => cmd(() => sp.pause(), () => { state.progressMs = position(); state.at = clock.now(); state.isPlaying = false; });
export const toggle = () => (state.isPlaying ? pause() : play());
export const next = () => cmd(() => sp.next());
export const prev = () => cmd(() => sp.previous());
export const setShuffle = (on) => cmd(() => sp.shuffle(on), () => { state.shuffle = on; });
export const cycleRepeat = () => {
  const m = { off: 'context', context: 'track', track: 'off' }[state.repeat] || 'off';
  return cmd(() => sp.repeat(m), () => { state.repeat = m; });
};
export function seek(ms) {
  const t = state.track;
  if (!t) return Promise.resolve();
  const pos = clamp(ms, 0, t.duration_ms - 500);
  seekGuard = { id: t.id, pos, until: clock.now() + 2500 };
  return cmd(() => sp.seek(pos), () => { state.progressMs = pos; state.at = clock.now(); });
}
export const seekBy = (delta) => seek(position() + delta);

/** Start a specific track again, within its original context if we know it. */
export async function playTrack(track, context, positionMs = 0) {
  const uri = track.uri;
  const body = context?.uri && /:(playlist|album)\:/.test(context.uri) ? { context_uri: context.uri, offset: { uri }, position_ms: positionMs }
    : { uris: [uri], position_ms: positionMs };
  try { await sp.play(body); } catch (e) {
    if (body.context_uri) await sp.play({ uris: [uri], position_ms: positionMs }); else throw e;
  }
  settle();
}
