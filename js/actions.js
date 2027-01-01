// User-level actions: banish, keep, enlist, undo. Each records undo info and emits on `actions`.
import * as store from './store.js';
import * as P from './player.js';
import * as L from './library.js';
import { Emitter, artistNames } from './util.js';

export const actions = new Emitter();
export const toast = (msg, opts) => actions.emit('toast', msg, opts);
/** The engine sets `session` while it is waiting on a decision; it then owns what happens next (skip / play in full). */
export const ctx = { session: false };
const skipDefault = (override, setting) => override ?? (ctx.session ? false : store.get(setting));

const slim = (t) => ({
  id: t.id, uri: t.uri, name: t.name, artists: (t.artists || []).map((a) => ({ name: a.name })),
  img: t.album?.images?.[t.album.images.length - 1]?.url || null, duration_ms: t.duration_ms, type: t.type,
});
const names = (pls) => pls.map((p) => p.name).join(', ');
const cur = () => {
  const t = P.state.track;
  if (!t || t.type === 'episode' || !t.id || t.is_local) { toast('Nothing actionable is playing', { kind: 'warn' }); return null; }
  return t;
};
const wrap = async (label, fn) => {
  try { return await fn(); } catch (e) {
    console.error(e);
    toast(`${label} failed: ${e.message}`, { kind: 'error' });
    return null;
  }
};

export async function banish({ skip } = {}) {
  const t = cur(); if (!t) return;
  return wrap('Banish', async () => {
    const protect = new Set(store.get('banish.protect'));
    const targets = L.membership(t.id).filter((p) => p.editable && !protect.has(p.id));
    const context = P.state.context ? { uri: P.state.context.uri } : null;
    const removed = [];
    await Promise.all(targets.map(async (p) => { await L.removeFrom(p.id, t); removed.push({ id: p.id, name: p.name }); }));

    let verified = null;
    if (store.get('banish.verify') && removed.length) {
      verified = true;
      for (const r of removed) {
        const pl = L.playlistById(r.id);
        if (pl && pl.total > 400) continue; // too big to re-read cheaply: trust the 200
        const ids = await L.rescan(r.id);
        if (ids?.has(t.id)) { verified = false; toast(`“${r.name}” still contains it`, { kind: 'error' }); }
      }
    }
    let unliked = false;
    if (store.get('banish.unlike') && L.isLiked(t.id)) { await L.setLiked(t, false); unliked = true; }

    const entry = store.pushUndo({ type: 'banish', track: slim(t), playlists: removed, unliked, context, positionMs: Math.round(P.position()) });
    toast(removed.length
      ? `Banished from ${names(removed)}${verified ? ' ✓' : ''}`
      : 'Not in any playlist, skipping', { undo: entry.id, kind: 'banish' });
    const doSkip = skipDefault(skip, 'banish.skipAfter');
    actions.emit('done', 'banish', { track: t, removed });
    if (doSkip) await P.next();
  });
}

export async function keep({ skip } = {}) {
  const t = cur(); if (!t) return;
  return wrap('Keep', async () => {
    await L.loadLiked(t);
    if (L.isLiked(t.id) && store.get('keep.toggleOff')) {
      await L.setLiked(t, false);
      toast('Removed from Liked Songs');
      actions.emit('done', 'unkeep', { track: t });
      return;
    }
    await L.setLiked(t, true);
    const mode = store.get('keep.removeFrom');
    const protect = new Set(store.get('banish.protect'));
    const sel = new Set(store.get('keep.removeList'));
    const rm = mode === 'none' ? [] : L.membership(t.id).filter((p) => p.editable && !protect.has(p.id) && (mode === 'all' || sel.has(p.id)));
    await Promise.all(rm.map((p) => L.removeFrom(p.id, t)));
    let added = [];
    if (store.get('keep.enlistAfter')) added = await enlistQuickInner(t);
    const skipped = skipDefault(skip, 'keep.skipAfter');
    const entry = store.pushUndo({ type: 'keep', track: slim(t), removed: rm.map((p) => ({ id: p.id, name: p.name })), added, skipped,
      context: P.state.context ? { uri: P.state.context.uri } : null, positionMs: Math.round(P.position()) });
    toast('Kept ♥' + (rm.length ? ` · out of ${names(rm)}` : '') + (added.length ? ` · into ${names(added)}` : ''), { undo: entry.id, kind: 'keep' });
    actions.emit('done', 'keep', { track: t });
    if (skipped) await P.next();
  });
}

async function enlistQuickInner(t) {
  const added = [];
  for (const id of store.get('enlist.quick')) {
    const p = L.playlistById(id);
    if (p?.editable && !L.contains(id, t.id)) { await L.addTo(id, t); added.push({ id, name: p.name }); }
  }
  return added;
}

/** Returns false if there are no quick targets (caller should open the checklist). */
export async function enlistQuick({ skip } = {}) {
  const t = cur(); if (!t) return true;
  if (!store.get('enlist.quick').length) return false;
  await wrap('Enlist', async () => {
    const added = await enlistQuickInner(t);
    if (!added.length) { toast('Already in all quick targets'); return; }
    const entry = store.pushUndo({ type: 'enlist', track: slim(t), added, removed: [] });
    toast(`Enlisted to ${names(added)}`, { undo: entry.id, kind: 'enlist' });
    actions.emit('done', 'enlist', { track: t });
    if (skipDefault(skip, 'enlist.skipAfter')) await P.next();
  });
  return true;
}

/** Toggle one playlist for the current track (checklist and chips). Rapid toggles coalesce into one undo entry. */
export async function setMembership(plId, wantIn) {
  const t = cur(); if (!t) return;
  const p = L.playlistById(plId);
  if (!p?.editable) { toast('That playlist is read-only', { kind: 'warn' }); return; }
  await wrap(wantIn ? 'Enlist' : 'Remove', async () => {
    if (wantIn && !L.contains(plId, t.id)) await L.addTo(plId, t);
    if (!wantIn && L.contains(plId, t.id)) await L.removeFrom(plId, t);
    const ref = { id: plId, name: p.name };
    const last = store.undoEntries()[0];
    let e = last && last.type === 'enlist' && last.track.id === t.id && Date.now() - last.at < 6000 ? last : null;
    if (!e) e = store.pushUndo({ type: 'enlist', track: slim(t), added: [], removed: [] });
    const drop = (arr) => arr.filter((x) => x.id !== plId);
    if (wantIn) { e.removed = drop(e.removed); if (!e.added.some((x) => x.id === plId)) e.added.push(ref); }
    else { e.added = drop(e.added); if (!e.removed.some((x) => x.id === plId)) e.removed.push(ref); }
    e.at = Date.now();
    if (!e.added.length && !e.removed.length) store.removeUndo(e.id); else store.updateUndo(e);
    actions.emit('done', wantIn ? 'enlist' : 'unlist', { track: t });
  });
}

export async function undo(id) {
  const e = id ? store.undoEntries().find((x) => x.id === id) : store.undoEntries()[0];
  if (!e) { toast('Nothing to undo'); return; }
  const t = e.track;
  await wrap('Undo', async () => {
    const tr = { id: t.id, uri: t.uri };
    if (e.type === 'banish') {
      for (const p of e.playlists) if (L.playlistById(p.id)) await L.addTo(p.id, tr);
      if (e.unliked) await L.setLiked(tr, true);
    } else if (e.type === 'keep') {
      await L.setLiked(tr, false);
      for (const p of e.removed || []) if (L.playlistById(p.id)) await L.addTo(p.id, tr);
      for (const p of e.added || []) await L.removeFrom(p.id, tr);
    } else if (e.type === 'enlist') {
      for (const p of e.added || []) await L.removeFrom(p.id, tr);
      for (const p of e.removed || []) await L.addTo(p.id, tr);
    }
    store.removeUndo(e.id);
    const skipped = e.type === 'banish' ? true : e.skipped;
    if (skipped && store.get('undo.resume')) await P.playTrack(tr, e.context, e.positionMs || 0);
    toast(`Undid ${e.type}: ${t.name} — ${artistNames(t)}`);
    actions.emit('done', 'undo', { entry: e });
  });
}
