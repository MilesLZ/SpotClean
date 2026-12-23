// Keyboard shortcuts + swipe gestures + ?do= deep links, all funneled into one dispatcher.
import * as store from './store.js';
import { ACTIONS } from './settings-schema.js';

let dispatch = () => {};
export const setDispatcher = (fn) => { dispatch = fn; };
let recording = null; // (binding) => void
export const startRecording = (cb) => { recording = cb; };

export function normalizeKey(e) {
  let k = e.key === ' ' ? 'space' : e.key.toLowerCase();
  if (['control', 'shift', 'alt', 'meta'].includes(k)) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.metaKey) mods.push('meta');
  const shiftMatters = e.shiftKey && (k.length > 1 || /[a-z0-9]/.test(k));
  if (shiftMatters) mods.push('shift');
  return [...mods, k].join('+');
}

export function bindingMap() {
  const map = new Map();
  for (const a of ACTIONS) {
    const v = store.get(`keys.${a.id}`);
    if (!v) continue;
    for (const b of String(v).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) map.set(b, a.id);
  }
  return map;
}

export function installKeys(isModalOpen) {
  addEventListener('keydown', (e) => {
    if (recording) {
      e.preventDefault();
      if (e.key === 'Escape') { recording(null); recording = null; return; }
      const b = normalizeKey(e);
      if (b) { recording(b); recording = null; }
      return;
    }
    const tag = e.target?.tagName;
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.target?.isContentEditable) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (e.key === 'Escape') { dispatch('escape', 'key'); return; }
    const b = normalizeKey(e);
    if (!b) return;
    const action = bindingMap().get(b);
    if (!action) return;
    if (e.repeat && !['seekFwd', 'seekBack'].includes(action)) return;
    // let space/enter keep working on focused buttons only when focus is on one
    if (action === 'playpause' && tag === 'BUTTON') return;
    e.preventDefault();
    dispatch(action, 'key');
  });
}

/** Swipe on an element. Never fires destructive actions without the dispatcher's confirm step. */
export function installSwipe(el, onProgress) {
  let start = null;
  el.addEventListener('pointerdown', (e) => {
    if (!store.get('swipe.enabled') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    el.setPointerCapture(e.pointerId);
  });
  const dir = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const d = dir(dx, dy);
    const need = store.get('swipe.threshold');
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    const action = store.get(`swipe.${d}`);
    onProgress?.({ dx, dy, dir: d, ready: dist >= need && action !== 'none', action, frac: Math.min(1, dist / need) });
  });
  const end = (e, cancel) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    onProgress?.(null);
    if (cancel) return;
    const d = dir(dx, dy);
    if (Math.max(Math.abs(dx), Math.abs(dy)) < store.get('swipe.threshold')) return;
    const action = store.get(`swipe.${d}`);
    if (action && action !== 'none') dispatch(action, 'swipe');
  };
  el.addEventListener('pointerup', (e) => end(e, false));
  el.addEventListener('pointercancel', (e) => end(e, true));
}

/** Hold-to-confirm for a button. Calls onConfirm after holdMs; Enter/Space fall back to the normal dispatcher. */
export function installHold(btn, onConfirm, onTap) {
  let t = null;
  const cancel = () => { clearTimeout(t); t = null; btn.classList.remove('holding'); };
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (store.get('banish.confirm') !== 'hold') return;
    const ms = store.get('banish.holdMs');
    btn.style.setProperty('--hold', ms + 'ms');
    btn.classList.add('holding');
    t = setTimeout(() => { cancel(); btn.dataset.fired = '1'; onConfirm(); }, ms);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, cancel));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', () => {
    if (btn.dataset.fired) { delete btn.dataset.fired; return; }
    onTap();
  });
}

/** ?do=keep, web+spotclean:keep (protocol handler), launchQueue targets. */
export function installDeepLinks(run) {
  const fromUrl = (u) => {
    try {
      const url = new URL(u);
      const d = url.searchParams.get('do') || decodeURIComponent((url.searchParams.get('url') || '').replace(/^web\+spotclean:\/*/, ''));
      if (d) run(d.replace(/^\//, ''));
    } catch { /* ignore */ }
  };
  fromUrl(location.href);
  if (location.search.includes('do=')) history.replaceState({}, '', location.pathname);
  window.launchQueue?.setConsumer((p) => { if (p.targetURL) fromUrl(p.targetURL); window.focus(); });
}
