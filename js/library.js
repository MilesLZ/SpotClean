// Local index of "which playlists contain which track" (Spotify has no such endpoint),
// plus a small cache of Liked Songs status.
import * as sp from './spotify.js';
import * as store from './store.js';
import { Emitter, clock } from './util.js';

export const library = new Emitter();
export const lib = {
  me: null,
  playlists: [],          // [{id,name,owner,editable,snapshot,total,image}]
  tracks: new Map(),      // playlistId -> Set(trackId)
  snapshots: {},          // playlistId -> snapshot_id when scanned
  scannedAt: {},
  progress: null,         // {done,total,name}
  loading: false,
};
const liked = new Map();  // trackId -> bool

// ---- tiny IndexedDB key/value wrapper (falls back to nothing if unavailable)
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('spotclean', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function kvGet(k) {
  try { const db = await idb(); return await new Promise((res) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); } catch { return undefined; }
}
async function kvSet(k, v) {
  try { const db = await idb(); await new Promise((res) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = res; }); } catch { /* ignore */ }
}
let saveT;
const saveSoon = () => {
  clearTimeout(saveT);
  saveT = setTimeout(() => kvSet('index', {
    v: 1, userId: lib.me?.id, playlists: lib.playlists, snapshots: lib.snapshots, scannedAt: lib.scannedAt,
    tracks: Object.fromEntries([...lib.tracks].map(([k, s]) => [k, [...s]])),
  }), 800);
};

const pick = (p, meId) => ({
  id: p.id, name: p.name || 'Untitled', owner: p.owner?.id, ownerName: p.owner?.display_name || p.owner?.id,
  editable: p.owner?.id === meId || p.collaborative === true,
  snapshot: p.snapshot_id, total: p.tracks?.total ?? p.items?.total ?? 0,
  image: p.images?.[p.images.length - 1]?.url || p.images?.[0]?.url || null,
});

export const excluded = () => new Set(store.get('library.exclude'));
export const isTracked = (p) => !excluded().has(p.id) && (p.editable || store.get('library.scope') === 'all');
export const playlistById = (id) => lib.playlists.find((p) => p.id === id);

export async function init() {
  lib.me = await sp.me();
  const cached = await kvGet('index');
  if (cached?.userId === lib.me.id) {
    lib.playlists = cached.playlists || [];
    lib.snapshots = cached.snapshots || {};
    lib.scannedAt = cached.scannedAt || {};
    for (const [k, ids] of Object.entries(cached.tracks || {})) lib.tracks.set(k, new Set(ids));
    library.emit('change');
  }
  refreshAll(); // background
}

let running = null;
export function refreshAll({ force = false } = {}) {
  running ||= (async () => {
    lib.loading = true; library.emit('change');
    try {
      const raw = await sp.myPlaylists();
      lib.playlists = raw.map((p) => pick(p, lib.me.id));
      const live = new Set(lib.playlists.map((p) => p.id));
      for (const k of [...lib.tracks.keys()]) if (!live.has(k)) { lib.tracks.delete(k); delete lib.snapshots[k]; }
      library.emit('change');
      const todo = lib.playlists.filter((p) => isTracked(p) && (force || !lib.tracks.has(p.id)
        || lib.snapshots[p.id] !== p.snapshot || !p.snapshot));
      let done = 0;
      const queue = [...todo];
      await Promise.all([0, 1, 2].map(async () => {
        for (let p; (p = queue.shift());) {
          lib.progress = { done, total: todo.length, name: p.name }; library.emit('change');
          try { await scan(p); } catch (e) { console.warn('scan failed', p.name, e); }
          done++;
        }
      }));
    } finally {
      lib.loading = false; lib.progress = null; running = null; library.emit('change'); saveSoon();
    }
  })();
  return running;
}

async function scan(p) {
  const ids = await sp.playlistTrackIds(p.id);
  lib.tracks.set(p.id, new Set(ids));
  lib.snapshots[p.id] = p.snapshot;
  lib.scannedAt[p.id] = clock.now();
  library.emit('change');
}

/** Re-read one playlist now (used for verification). */
export async function rescan(id) {
  const p = playlistById(id);
  if (!p) return null;
  await scan(p);
  saveSoon();
  return lib.tracks.get(id);
}

export const membership = (trackId) => lib.playlists.filter((p) => lib.tracks.get(p.id)?.has(trackId));
export const contains = (plId, trackId) => !!lib.tracks.get(plId)?.has(trackId);

export function note(plId, trackId, present, snapshot) {
  let s = lib.tracks.get(plId);
  if (!s) lib.tracks.set(plId, (s = new Set()));
  present ? s.add(trackId) : s.delete(trackId);
  const p = playlistById(plId);
  if (p && snapshot) { p.snapshot = snapshot; lib.snapshots[plId] = snapshot; }
  if (p) p.total += present ? 1 : -1;
  library.emit('change');
  saveSoon();
}

export async function addTo(plId, track) {
  const r = await sp.addToPlaylist(plId, [track.uri]);
  note(plId, track.id, true, r?.snapshot_id);
}
export async function removeFrom(plId, track) {
  const r = await sp.removeFromPlaylist(plId, [track.uri]);
  note(plId, track.id, false, r?.snapshot_id);
}

/** Editable playlists in display order: favorites first. */
export function checklist() {
  const fav = store.get('enlist.favorites');
  const rank = (p) => { const i = fav.indexOf(p.id); return i < 0 ? 999 : i; };
  return lib.playlists.filter((p) => p.editable && !excluded().has(p.id))
    .filter((p) => store.get('enlist.showAll') || fav.includes(p.id))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// ---- liked songs
export const isLiked = (trackId) => liked.get(trackId);
export async function loadLiked(track) {
  if (!track?.uri || track.type === 'episode') return false;
  if (!liked.has(track.id)) {
    try { liked.set(track.id, await sp.isSaved(track.uri)); library.emit('change'); } catch { return false; }
  }
  return liked.get(track.id);
}
export async function setLiked(track, on) {
  await (on ? sp.saveTrack(track.uri) : sp.unsaveTrack(track.uri));
  liked.set(track.id, on);
  library.emit('change');
}

/** test helper */
export const _resetCaches = () => liked.clear();
