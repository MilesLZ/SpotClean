// Main screen: now playing, chips, tiles, transport, sheets, toasts.
import * as store from './store.js';
import * as P from './player.js';
import * as L from './library.js';
import * as A from './actions.js';
import * as E from './engine.js';
import * as sp from './spotify.js';
import { sync, status as syncStatus } from './sync.js';
import { installSwipe, installHold, bindingMap } from './input.js';
import { TILE_FOR } from './tiles.js';
import { ACTIONS } from './settings-schema.js';
import { h, $, fmtTime, artistNames, clamp, buzz } from './util.js';

export const I = {
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="6" y="4" width="13" height="17" rx="2.5" transform="rotate(8 12 12)"/><rect x="4" y="3" width="13" height="17" rx="2.5" transform="rotate(-6 10 11)"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M6 6l9 6-9 6zM16 6h2v12h-2z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M18 6l-9 6 9 6zM6 6h2v12H6z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h3c5 0 7 12 12 12h3M3 18h3c1.5 0 2.7-.9 3.7-2.2M14 8c1-1.3 2.3-2 4-2h3M18 3l3 3-3 3M18 15l3 3-3 3"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>',
  device: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/></svg>',
};

let refs = {};
let ctx = { run: () => {}, openSettings: () => {} };

// ---------- toasts
const toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' });
export function toast(msg, o = {}) {
  const kids = [h('span', null, msg)];
  if (o.undo) kids.push(h('button', { onclick: () => { A.undo(o.undo); t.remove(); } }, 'Undo'));
  if (o.action) kids.push(h('button', { class: o.action.danger ? 'danger' : '', onclick: () => { o.action.fn(); t.remove(); } }, o.action.label));
  const t = h('div', { class: `toast ${o.kind || ''}`, role: 'status' }, kids);
  toastBox.append(t);
  while (toastBox.children.length > 3) toastBox.firstChild.remove();
  setTimeout(() => t.remove(), o.ms || (o.undo || o.action ? 6000 : 3200));
  return t;
}
A.actions.on('toast', toast);
P.player.on('error', (e) => {
  if (e.status === 404 && /device/i.test(e.reason + e.message)) toast('No active Spotify device. Open Spotify somewhere, or pick one.', { kind: 'warn', action: { label: 'Devices', fn: () => openDevices() } });
  else if (e.status === 403 && /premium/i.test(e.reason + e.message)) toast('Spotify Premium is required to control playback.', { kind: 'error' });
});

// ---------- sheets
let stack = [];
export function openSheet(title, content, { onClose, onRender } = {}) {
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': title }, h('h2', null, title, h('button', { class: 'ibtn', 'aria-label': 'Close', onclick: () => close() }, '✕')), content);
  const scrim = h('div', { class: 'scrim', onclick: (e) => { if (e.target === scrim) close(); } }, sheet);
  const entry = { scrim, onClose, onRender, title };
  function close() { scrim.remove(); stack = stack.filter((s) => s !== entry); onClose?.(); }
  entry.close = close;
  stack.push(entry);
  document.body.append(scrim);
  return entry;
}
export const closeTop = () => { const s = stack[stack.length - 1]; if (s) { s.close(); return true; } return false; };
export const sheetOpen = (title) => stack.some((s) => s.title === title);

export function openEnlist() {
  const t = P.state.track;
  if (!t) { toast('Nothing playing'); return; }
  const q = h('input', { class: 'search', type: 'search', placeholder: 'Search playlists…', 'aria-label': 'Search playlists' });
  const list = h('div', { class: 'list' });
  const draw = () => {
    const track = P.state.track; if (!track) return;
    const needle = q.value.trim().toLowerCase();
    const fav = new Set(store.get('enlist.favorites'));
    list.replaceChildren(...L.checklist().filter((p) => !needle || p.name.toLowerCase().includes(needle)).map((p) => {
      const inn = L.contains(p.id, track.id);
      return h('button', { class: `row-item ${inn ? 'in' : ''}`, 'aria-pressed': String(inn), onclick: async () => { buzz(); await A.setMembership(p.id, !L.contains(p.id, track.id)); draw(); } },
        p.image ? h('img', { src: p.image, alt: '' }) : h('img', { alt: '' }),
        h('span', { class: 't' }, (fav.has(p.id) ? '★ ' : '') + p.name, h('small', null, `${p.total} tracks`)),
        h('span', { class: 'check' }, inn ? '✓' : ''));
    }));
    if (!list.children.length) list.append(h('div', { class: 'empty' }, L.lib.loading ? 'Scanning your playlists…' : 'No playlists match.'));
  };
  q.addEventListener('input', draw);
  const off = L.library.on('change', draw);
  const body = h('div', null, h('div', { class: 'sub', style: { marginBottom: '10px' } }, `${t.name} — ${artistNames(t)}`), q, list);
  draw();
  openSheet('Enlist', body, { onClose: off });
  setTimeout(() => matchMedia('(pointer:fine)').matches && q.focus(), 50);
}

export function openUndo() {
  const body = h('div', { class: 'list' });
  const draw = () => {
    const es = store.undoEntries();
    body.replaceChildren(...(es.length ? es.map((e) => h('button', { class: 'row-item', onclick: async () => { await A.undo(e.id); draw(); } },
      e.track.img ? h('img', { src: e.track.img, alt: '' }) : h('img', { alt: '' }),
      h('span', { class: 't' }, `${e.type[0].toUpperCase() + e.type.slice(1)} · ${e.track.name}`,
        h('small', null, [(e.playlists || e.added || []).length ? `${e.type === 'banish' ? 'out of' : 'into'} ${(e.playlists || e.added).map((p) => p.name).join(', ')}` : '', (e.removed || []).length && e.type !== 'banish' ? `out of ${e.removed.map((p) => p.name).join(', ')}` : ''].filter(Boolean).join(' · ') || artistNames(e.track))),
      h('span', null, '↶'))) : [h('div', { class: 'empty' }, 'Nothing to undo yet.')]));
  };
  draw();
  const off = store.onChange(draw);
  openSheet('Undo history', body, { onClose: off });
}

export async function openDevices() {
  const body = h('div', { class: 'list' }, h('div', { class: 'empty' }, 'Looking for devices…'));
  openSheet('Devices', body);
  try {
    const ds = await sp.devices();
    body.replaceChildren(...(ds.length ? ds.map((d) => h('button', { class: `row-item ${d.is_active ? 'in' : ''}`, onclick: async () => { await sp.transfer(d.id, true); toast(`Playing on ${d.name}`); closeTop(); P.refresh(); } },
      h('span', { class: 't' }, d.name, h('small', null, d.type)), h('span', { class: 'check' }, d.is_active ? '▶' : ''))) : [h('div', { class: 'empty' }, 'No devices found. Open Spotify on your phone or computer, then try again.')]));
  } catch (e) { body.replaceChildren(h('div', { class: 'empty' }, e.message)); }
}

export function openHelp() {
  const map = bindingMap();
  const by = {};
  for (const [k, a] of map) (by[a] ||= []).push(k);
  const pretty = (k) => k.split('+').map((p) => ({ space: 'Space', arrowright: '→', arrowleft: '←', arrowup: '↑', arrowdown: '↓' }[p] || (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)))).join(' + ');
  const rows = ACTIONS.filter((a) => by[a.id]).map((a) => h('div', { class: 'help-row' }, h('span', null, a.label),
    h('span', null, by[a.id].map((k) => h('kbd', null, pretty(k))))));
  openSheet('Keyboard shortcuts', h('div', null, ...rows,
    h('p', { class: 'sub', style: { whiteSpace: 'normal', marginTop: '14px' } }, 'Banish always asks for a second press (or Enter) within 3 seconds. Browsers cannot grab global hotkeys: see the README for bringing the window to front with an OS shortcut.')));
}

// ---------- screens
export function loginScreen({ onLogin, redirect, error }) {
  const input = h('input', { type: 'text', placeholder: 'Spotify Client ID', value: store.get('l.clientId'), autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Spotify client ID' });
  return h('div', { class: 'center' },
    h('h1', null, 'SpotClean'),
    h('p', null, 'Find new music faster: banish, keep and sample songs, right on top of Spotify.'),
    error && h('p', { style: { color: '#ff8a9c' } }, error),
    h('p', null, '1. Create an app at developer.spotify.com. 2. Add this Redirect URI:'), h('code', null, redirect),
    h('p', null, '3. Paste its Client ID:'), input,
    h('button', { class: 'tile on', style: { '--m1': 'var(--m-star)', '--m2': 'var(--m-lattice)', minHeight: '72px' }, onclick: () => { store.set('l.clientId', input.value.trim()); onLogin(); } },
      h('span', { class: 'lbl' }, 'Connect Spotify')));
}

export function offScreen(turnOn) {
  return h('div', { class: 'center' }, h('h1', null, 'SpotClean is off'), h('p', null, 'Spotify is fully in control. Nothing is polled, skipped or changed.'),
    h('button', { class: 'tile', style: { '--m1': 'var(--m-rings)', '--m2': 'var(--m-star)', minHeight: '72px' }, onclick: turnOn }, h('span', { class: 'lbl' }, 'Turn on')));
}

// ---------- main shell
const TILES = [
  { id: 'banish', label: 'Banish', i: 0 }, { id: 'keep', label: 'Keep', i: 1 },
  { id: 'enlist', label: 'Enlist', i: 2, split: true }, { id: 'undo', label: 'Undo', i: 3 },
  { id: 'taster', label: 'Taster', i: 4 }, { id: 'flight', label: 'Flight', i: 5 },
];

function tileEl(def) {
  const [m1, m2] = TILE_FOR[def.id];
  const lbl = h('span', { class: 'lbl' }, def.label, h('small', null, ''));
  const b = h('button', { class: 'tile', dataset: { tile: def.id, rot: String(def.i % 4) }, style: { '--i': def.i, '--m1': `var(--m-${m1})`, '--m2': `var(--m-${m2})` } }, h('span', { class: 'fill' }), lbl);
  if (def.id === 'banish') {
    installHold(b, () => { buzz([20, 40, 20]); ctx.run('banish', 'hold'); }, () => ctx.run('banish', 'button'));
  } else {
    b.addEventListener('click', () => { buzz(); ctx.run(def.id, 'button'); });
  }
  refs[def.id] = { b, sub: lbl.querySelector('small') };
  if (def.split) {
    const caret = h('button', { class: 'tile caret', dataset: { rot: '2' }, 'aria-label': 'Choose playlists', style: { '--i': def.i, animation: 'none' }, onclick: () => ctx.run('enlistMenu', 'button') }, '▾');
    return h('div', { class: 'split', dataset: { tile: 'enlist-wrap' } }, b, caret);
  }
  return b;
}

export function buildMain(c) {
  ctx = c; refs = {};
  const art = h('div', { class: 'art-wrap' });
  const hint = h('div', { class: 'swipe-hint' });
  const card = h('div', { class: 'card' }, art, hint);
  card.style.touchAction = 'none';
  installSwipe(card, (p) => {
    if (!p) { art.style.transform = ''; hint.classList.remove('show', 'ready'); return; }
    art.style.transform = `translate(${p.dx * .35}px, ${p.dy * .35}px) rotate(${p.dx * .02}deg)`;
    hint.classList.toggle('show', p.action !== 'none' && p.frac > .25);
    hint.classList.toggle('ready', p.ready);
    hint.style.setProperty('--frac', p.frac);
    hint.textContent = (ACTIONS.find((a) => a.id === p.action)?.label || '').replace(/ \(.*\)/, '') + (p.action === 'banish' ? ' → confirm' : '');
  });
  refs.art = art; refs.card = card;
  refs.title = h('div', { class: 'title' }); refs.sub = h('div', { class: 'sub' });
  refs.chips = h('div', { class: 'chips', 'aria-label': 'Playlists containing this song' });
  refs.banner = h('div', { class: 'banner', hidden: true });
  const meta = h('div', { class: 'meta' }, refs.title, refs.sub, refs.chips);
  const grid = h('div', { class: 'grid' }, ...TILES.map(tileEl));
  const left = h('div', null, card, meta);
  const right = h('div', { class: 'col-r' }, refs.banner, grid);
  const main = h('main', null, left, right);

  // top bar
  refs.syncDot = h('span', { class: 'dot' });
  refs.deviceBtn = h('button', { class: 'ibtn', 'aria-label': 'Devices', onclick: () => openDevices(), html: I.device });
  refs.deviceName = h('span', { class: 'devname' });
  refs.deviceBtn.append(refs.deviceName);
  const top = h('div', { class: 'topbar' },
    h('div', { class: 'brand' }, h('b', null, 'SpotClean')),
    refs.deviceBtn,
    h('button', { class: 'ibtn', 'aria-label': 'Sync status', title: 'Sync', onclick: () => toast(syncText()) }, refs.syncDot),
    h('button', { class: 'ibtn', 'aria-label': 'Swipe mode', onclick: () => ctx.run('swipemode', 'button'), html: I.cards }),
    h('button', { class: 'ibtn helpbtn', 'aria-label': 'Shortcut help', onclick: openHelp, html: I.help }),
    h('button', { class: 'ibtn', 'aria-label': 'Settings', onclick: c.openSettings, html: I.gear }),
    h('button', { class: 'ibtn power', 'aria-label': 'Turn SpotClean off', onclick: () => ctx.run('power', 'button'), html: I.power }));

  // transport
  refs.cur = h('span', null, '0:00'); refs.dur = h('span', null, '0:00');
  refs.segs = h('div');
  refs.track = h('div', { class: 'track', role: 'slider', 'aria-label': 'Playback position', tabindex: '0' },
    h('div', { class: 'rail' }, h('div', { class: 'fillbar' })), refs.segs, h('div', { class: 'knob' }));
  seekable(refs.track);
  const cb = (cls, icon, label, fn) => h('button', { class: `cbtn ${cls}`, 'aria-label': label, onclick: fn, html: icon });
  refs.shuffle = cb('sm', I.shuffle, 'Shuffle', () => ctx.run('shuffle', 'button'));
  refs.repeat = cb('sm', I.repeat, 'Repeat', () => ctx.run('repeat', 'button'));
  refs.pp = cb('main', I.play, 'Play / pause', () => ctx.run('playpause', 'button'));
  const transport = h('div', { class: 'transport' },
    h('div', { class: 'scrub' }, refs.cur, refs.track, refs.dur),
    h('div', { class: 'ctrls' }, refs.shuffle, cb('', I.prev, 'Previous', () => ctx.run('prev', 'button')), refs.pp, cb('', I.next, 'Next', () => ctx.run('next', 'button')), refs.repeat));

  refs.off = h('div', { class: 'offbanner', hidden: true }, 'SpotClean is off, Spotify has control');
  const root = h('div', { id: 'main-ui', style: { display: 'contents' } }, top, refs.off, main, transport, toastBox);
  return root;
}

function seekable(track) {
  let drag = false;
  const at = (e) => { const r = track.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  track.addEventListener('pointerdown', (e) => { drag = true; track.setPointerCapture(e.pointerId); preview(at(e)); });
  track.addEventListener('pointermove', (e) => drag && preview(at(e)));
  track.addEventListener('pointerup', (e) => { if (!drag) return; drag = false; const t = P.state.track; if (t) P.seek(at(e) * t.duration_ms); });
  track.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { P.seekBy(5000); e.stopPropagation(); } if (e.key === 'ArrowLeft') { P.seekBy(-5000); e.stopPropagation(); } });
  const preview = (f) => { track.style.setProperty('--p', f); const t = P.state.track; if (t) refs.cur.textContent = fmtTime(f * t.duration_ms); };
  track.isDragging = () => drag;
}

const syncText = () => ({ off: 'Sync is off (this device only). Add a sync URL in settings.', ok: 'Synced across devices ✓', syncing: 'Syncing…', error: `Sync problem: ${syncStatus.error}` }[syncStatus.state]);

// ---------- rendering
let lastChipsKey = '', lastBannerKey = '';
export function render() {
  const t = P.state.track;
  const power = store.get('x.power');
  refs.off.hidden = power;
  document.querySelector('.power')?.classList.toggle('off', !power);
  const dev = P.state.device;
  refs.deviceName.textContent = dev ? dev.name : 'No device';
  refs.syncDot.className = `dot ${syncStatus.state}`;
  refs.title.textContent = t ? t.name : 'Nothing playing';
  refs.sub.textContent = t ? `${artistNames(t)} · ${t.album?.name || t.show?.name || ''}` : 'Start something in Spotify';
  const img = t?.album?.images?.[0]?.url || t?.images?.[0]?.url;
  if (img) { if (refs.art.firstChild?.src !== img) refs.art.replaceChildren(h('img', { src: img, alt: 'Album art' })); }
  else refs.art.replaceChildren(h('div', { class: 'art-empty' }, 'Open Spotify on any device and press play.'));

  refs.pp.innerHTML = P.state.isPlaying ? I.pause : I.play;
  refs.shuffle.classList.toggle('on', P.state.shuffle);
  refs.repeat.classList.toggle('on', P.state.repeat !== 'off');
  refs.repeat.title = `Repeat: ${P.state.repeat}`;
  refs.dur.textContent = fmtTime(t?.duration_ms || 0);

  // chips
  const members = t ? L.membership(t.id) : [];
  const liked = t ? L.isLiked(t.id) : undefined;
  const key = JSON.stringify([t?.id, members.map((m) => m.id), liked, L.lib.loading]);
  if (key !== lastChipsKey) {
    lastChipsKey = key;
    const chips = [];
    if (t && t.type !== 'episode') {
      chips.push(h('button', { class: `chip ${liked ? 'in' : ''} ${liked === undefined ? 'loading' : ''}`, 'aria-pressed': String(!!liked), onclick: () => A.keep() }, '♥ ', h('span', null, 'Liked')));
      for (const p of members) chips.push(h('button', { class: `chip in ${p.editable ? '' : 'ro'}`, title: p.editable ? `Remove from ${p.name}` : 'Read-only playlist', onclick: () => p.editable && A.setMembership(p.id, false) }, h('span', null, p.name), p.editable && h('i', null, '×')));
      if (!members.length && !L.lib.loading) chips.push(h('span', { class: 'sub', style: { alignSelf: 'center' } }, 'In no playlists'));
      if (L.lib.loading && !members.length) chips.push(h('span', { class: 'sub', style: { alignSelf: 'center' } }, L.lib.progress ? `Scanning playlists ${L.lib.progress.done}/${L.lib.progress.total}…` : 'Loading playlists…'));
      chips.push(h('button', { class: 'chip add', onclick: openEnlist, 'aria-label': 'Add to playlists' }, '+ playlist'));
    }
    refs.chips.replaceChildren(...chips);
  }

  // tiles
  const es = store.undoEntries();
  const fl = store.get('x.flight');
  const mine = fl.on && fl.owner === store.deviceId();
  const mode = E.s.mode;
  refs.keep.b.classList.toggle('on', !!liked);
  refs.keep.sub.textContent = liked ? 'liked ♥' : 'add to liked';
  const names = members.filter((m) => m.editable).map((m) => m.name);
  refs.enlist.b.parentElement.classList.toggle('on', names.length > 0);
  refs.enlist.sub.textContent = names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : (store.get('enlist.quick').length ? 'quick add' : 'choose…');
  refs.undo.b.disabled = !es.length;
  refs.undo.sub.textContent = es[0] ? `${es[0].type}: ${es[0].track.name}` : 'nothing yet';
  refs.flight.b.classList.toggle('on', fl.on);
  refs.flight.sub.textContent = fl.on ? (mine ? 'maybe mode ON' : `on ${fl.ownerName || 'other device'}`) : 'maybe mode';
  refs.taster.b.classList.toggle('on', mode === 'taster');
  refs.taster.sub.textContent = mode === 'taster' ? 'tasting…' : 'this song only';
  const deciding = E.s.phase === 'decision' && mode !== 'off';
  for (const id of ['keep', 'banish']) refs[id].b.classList.toggle('pulse', deciding);
  refs.enlist.b.classList.toggle('pulse', deciding);
  refs.banish.sub.textContent = store.get('banish.confirm') === 'hold' ? 'hold to confirm' : store.get('banish.confirm') === 'tap' ? 'tap, then confirm' : 'removes + skips';

  renderBanner(fl, mine);
  renderSegments();
}

function renderBanner(fl, mine) {
  const s = E.s;
  const key = JSON.stringify([s.mode, s.phase, s.idx, s.plan.length, fl.on, mine, fl.ownerName]);
  if (key === lastBannerKey) return;
  lastBannerKey = key;
  const b = refs.banner;
  b.hidden = true;
  if (fl.on && !mine) {
    b.hidden = false;
    b.replaceChildren(h('div', { class: 'row' }, h('span', null, `Flight is running on ${fl.ownerName || 'another device'}`), h('button', { class: 'mini', onclick: () => ctx.run('flightTakeover') }, 'Take over')));
    return;
  }
  if (s.mode === 'off') return;
  b.hidden = false;
  const label = s.mode === 'flight' ? 'Flight' : 'Taster';
  const pips = h('div', { class: 'pips' }, s.plan.map((_, i) => h('i', { class: i < s.idx || s.phase === 'decision' ? 'done' : i === s.idx ? 'now' : '' })));
  if (s.phase === 'decision') {
    refs.countdown = h('span', { class: 'big' }, '');
    refs.cbar = h('i');
    b.replaceChildren(
      h('div', { class: 'row' }, h('span', { class: 'big' }, 'Decide!'), refs.countdown),
      h('div', { class: 'bar' }, refs.cbar),
      h('div', { class: 'btns' }, h('button', { class: 'mini', onclick: () => ctx.run('next', 'button') }, 'Skip'), h('button', { class: 'mini', onclick: () => ctx.run('full') }, 'Hear it all'), h('button', { class: 'mini', onclick: () => ctx.run('replay') }, 'Replay samples')));
  } else {
    refs.countdown = null;
    b.replaceChildren(h('div', { class: 'row' }, h('span', null, `${label} · ${s.phase === 'advancing' ? 'next song…' : s.phase === 'full' ? 'playing in full' : `sample ${Math.min(s.idx + 1, s.plan.length)}/${s.plan.length}`}`), pips),
      ...(s.mode === 'taster' ? [h('div', { class: 'btns' }, h('button', { class: 'mini', onclick: () => ctx.run('taster') }, 'Cancel taster'))] : []));
  }
}

function renderSegments() {
  const t = P.state.track;
  const key = JSON.stringify([t?.id, E.s.plan, E.s.mode, E.s.idx]);
  if (refs.segKey === key) return;
  refs.segKey = key;
  refs.segs.replaceChildren(...(t && E.s.mode !== 'off' ? E.s.plan.map((sn, i) => h('div', { class: `seg ${i === E.s.idx ? 'now' : ''}`, style: { left: `${(sn.startMs / t.duration_ms) * 100}%`, width: `${((sn.endMs - sn.startMs) / t.duration_ms) * 100}%` } })) : []));
}

/** ~4×/s: progress bar and countdown only, no DOM churn. */
export function tickUI() {
  const t = P.state.track;
  if (!t || !refs.track || refs.track.isDragging?.()) return;
  const pos = P.position();
  refs.track.style.setProperty('--p', pos / t.duration_ms);
  refs.cur.textContent = fmtTime(pos);
  const left = E.decisionLeftMs();
  if (refs.countdown && E.s.phase === 'decision') {
    const sec = store.get(E.s.mode === 'taster' && !store.get('taster.useFlight') ? 'taster.decisionSec' : 'flight.decisionSec');
    refs.countdown.textContent = left == null ? 'take your time' : `${Math.ceil(left / 1000)}s · ${store.get(E.s.mode === 'taster' && !store.get('taster.useFlight') ? 'taster.onTimeout' : 'flight.onTimeout')}`;
    refs.cbar?.style.setProperty('--p', left == null ? 1 : left / (sec * 1000));
    refs.cbar?.parentElement && (refs.cbar.style.width = `${(left == null ? 1 : left / (sec * 1000)) * 100}%`);
  }
}

export function setArmed(on) { refs.banish?.b.classList.toggle('armed', on); }
export const el = () => $('#main-ui');
