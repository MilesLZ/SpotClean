// Thin Spotify Web API client. Spotify renamed several endpoints in 2026
// (/tracks -> /items, /me/tracks -> /me/library); each call tries the modern
// form first and falls back to the legacy one, remembering which worked.
import * as auth from './auth.js';
import { sleep } from './util.js';

const BASE = 'https://api.spotify.com/v1';

export class ApiError extends Error {
  constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
}

export async function api(path, { method = 'GET', query, body } = {}) {
  let url = BASE + path;
  if (query) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v != null) q.set(k, v);
    const s = q.toString();
    if (s) url += '?' + s;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const token = await auth.getToken();
    const res = await fetch(url, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && attempt < 2) { await auth.refresh(true); continue; }
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after') || 1);
      if (wait > 20) throw new ApiError(429, `Rate limited, retry in ${wait}s`);
      await sleep(wait * 1000 + 100);
      continue;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-json */ }
    if (!res.ok) throw new ApiError(res.status, data?.error?.message || res.statusText, data?.error?.reason);
    return data;
  }
  throw new ApiError(0, 'Request failed');
}

// ---- modern/legacy endpoint negotiation
const MK = 'spotclean.apimodes';
const modes = (() => { try { return JSON.parse(localStorage.getItem(MK)) || {}; } catch { return {}; } })();
const FALLBACK = [400, 404, 405, 410];
async function negotiate(key, modern, legacy) {
  if (modes[key] === 'legacy') return legacy();
  try {
    const r = await modern();
    if (modes[key] !== 'modern') { modes[key] = 'modern'; localStorage.setItem(MK, JSON.stringify(modes)); }
    return r;
  } catch (e) {
    if (modes[key] !== 'modern' && FALLBACK.includes(e.status)) {
      const r = await legacy();
      modes[key] = 'legacy';
      localStorage.setItem(MK, JSON.stringify(modes));
      return r;
    }
    throw e;
  }
}

// ---- profile / devices
export const me = () => api('/me');
export const devices = async () => (await api('/me/player/devices'))?.devices || [];
export const transfer = (deviceId, play = true) => api('/me/player', { method: 'PUT', body: { device_ids: [deviceId], play } });

// ---- playback
export const getPlayback = () => api('/me/player', { query: { additional_types: 'track,episode' } });
export const play = (body) => api('/me/player/play', { method: 'PUT', body });
export const pause = () => api('/me/player/pause', { method: 'PUT' });
export const next = () => api('/me/player/next', { method: 'POST' });
export const previous = () => api('/me/player/previous', { method: 'POST' });
export const seek = (ms) => api('/me/player/seek', { method: 'PUT', query: { position_ms: Math.round(ms) } });
export const shuffle = (on) => api('/me/player/shuffle', { method: 'PUT', query: { state: on } });
export const repeat = (mode) => api('/me/player/repeat', { method: 'PUT', query: { state: mode } });

// ---- playlists
export async function myPlaylists() {
  const out = [];
  let offset = 0;
  for (;;) {
    const page = await api('/me/playlists', { query: { limit: 50, offset } });
    out.push(...(page?.items || []).filter(Boolean));
    if (!page?.next) break;
    offset += 50;
  }
  return out;
}

const FIELDS = 'next,total,items(track(id,uri,is_local,type,linked_from),item(id,uri,is_local,type,linked_from))';
export async function playlistTrackIds(id, onProgress) {
  const ids = [];
  let offset = 0;
  for (;;) {
    const q = { limit: 100, offset, fields: FIELDS };
    const page = await negotiate('plitems',
      () => api(`/playlists/${id}/items`, { query: q }),
      () => api(`/playlists/${id}/tracks`, { query: q }));
    for (const it of page?.items || []) {
      const t = it.item || it.track;
      if (!t || t.is_local || !t.id) continue;
      ids.push(t.id);
      if (t.linked_from?.id) ids.push(t.linked_from.id);
    }
    onProgress?.(ids.length, page?.total);
    if (!page?.next) break;
    offset += 100;
  }
  return ids;
}

export const addToPlaylist = (id, uris) => negotiate('pladd',
  () => api(`/playlists/${id}/items`, { method: 'POST', body: { uris } }),
  () => api(`/playlists/${id}/tracks`, { method: 'POST', body: { uris } }));

export const removeFromPlaylist = (id, uris) => negotiate('pldel',
  () => api(`/playlists/${id}/items`, { method: 'DELETE', body: { items: uris.map((uri) => ({ uri })) } }),
  () => api(`/playlists/${id}/tracks`, { method: 'DELETE', body: { tracks: uris.map((uri) => ({ uri })) } }));

// ---- liked songs
const idOf = (uri) => uri.split(':').pop();
export const saveTrack = (uri) => negotiate('lib',
  () => api('/me/library', { method: 'PUT', query: { uris: uri } }),
  () => api('/me/tracks', { method: 'PUT', query: { ids: idOf(uri) } }));
export const unsaveTrack = (uri) => negotiate('lib',
  () => api('/me/library', { method: 'DELETE', query: { uris: uri } }),
  () => api('/me/tracks', { method: 'DELETE', query: { ids: idOf(uri) } }));
export const isSaved = async (uri) => (await negotiate('lib',
  () => api('/me/library/contains', { query: { uris: uri } }),
  () => api('/me/tracks/contains', { query: { ids: idOf(uri) } })))?.[0] === true;

/** test helper */
export const _resetModes = () => { for (const k of Object.keys(modes)) delete modes[k]; };
