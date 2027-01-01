// Swipe mode: a full-screen card for the playing song. Swipe it to act; the direction -> action map is in settings.
import * as store from './store.js';
import * as P from './player.js';
import * as L from './library.js';
import * as A from './actions.js';
import * as E from './engine.js';
import { ACTIONS } from './settings-schema.js';
import { I } from './ui.js';
import { h, fmtTime, artistNames, clamp, buzz } from './util.js';

let root = null;
let deps = null;
let refs = {};
let offs = [];
let timer = null;
let startedFlight = false;
let jumpedFor = null;

export const isOpen = () => !!root?.isConnected;

const nice = (id) => (ACTIONS.find((a) => a.id === id)?.label || '').replace(/ \(.*\)/, '').replace(' on/off', '');
const STAMP = { keep: 'KEEP ♥', banish: 'BANISH', next: 'SKIP', prev: 'BACK', enlist: 'ENLIST', enlistMenu: 'ENLIST…', undo: 'UNDO', flight: 'FLIGHT', taster: 'TASTE', playpause: 'PLAY / PAUSE', shuffle: 'SHUFFLE' };
const tone = (a) => (a === 'banish' ? 'bad' : ['keep', 'enlist', 'enlistMenu'].includes(a) ? 'good' : 'neutral');
const DIRS = ['right', 'left', 'up', 'down'];
const actionFor = (dir) => store.get(`swipemode.${dir}`);

/** Does this action move on to another song (so the card should fly away)? */
function advances(action) {
  if (action === 'next' || action === 'prev') return true;
  return ['keep', 'banish', 'enlist'].includes(action) && store.get('swipemode.advance');
}

function perform(action) {
  const sk = A.ctx.session ? undefined : store.get('swipemode.advance');
  switch (action) {
    case 'keep': A.keep({ skip: sk ?? false }); break;
    case 'banish':
      if (store.get('swipemode.banishConfirm') === 'undo') A.banish({ skip: sk ?? false });
      else deps.run('banish', 'swipe');
      break;
    case 'enlist': A.enlistQuick({ skip: sk ?? false }).then((ok) => { if (!ok) deps.openEnlist(); }); break;
    case 'none': break;
    default: deps.run(action, 'swipe');
  }
}

export function open(d) {
  if (isOpen()) return;
  deps = d;
  build();
  document.body.append(root);
  if (store.get('swipemode.play') === 'flight' && !store.get('x.flight').on) { deps.setFlight(true); startedFlight = true; }
  offs = [
    P.player.on('change', render),
    P.player.on('track', onTrack),
    E.engine.on('change', render),
    L.library.on('change', render),
    store.onChange(() => { renderEdges(); render(); }),
  ];
  timer = setInterval(tick, 250);
  render(); renderEdges();
}

export function close() {
  if (!isOpen()) return;
  root.remove(); root = null;
  offs.forEach((f) => f()); offs = [];
  clearInterval(timer);
  if (startedFlight) { startedFlight = false; deps.setFlight(false); }
}

function onTrack(t) {
  if (!t || store.get('swipemode.play') !== 'start' || jumpedFor === t.id) return;
  jumpedFor = t.id;
  setTimeout(() => {
    if (P.state.track?.id === t.id && P.position() < 8000) P.seek(t.duration_ms * (store.get('swipemode.startAt') / 100));
  }, 300);
}

function build() {
  refs = {};
  refs.art = h('div', { class: 'sm-art' });
  refs.title = h('div', { class: 'title' });
  refs.sub = h('div', { class: 'sub' });
  refs.chips = h('div', { class: 'sm-chips' });
  refs.stamp = h('div', { class: 'sm-stamp' });
  const plate = h('div', { class: 'sm-plate' }, refs.title, refs.sub, refs.chips);
  refs.card = h('div', { class: 'sm-card' }, refs.art, plate, refs.stamp);
  refs.edges = Object.fromEntries(DIRS.map((d) => [d, h('div', { class: `sm-edge e-${d}` })]));
  refs.status = h('div', { class: 'sm-status' });

  refs.cur = h('span', null, '0:00'); refs.dur = h('span', null, '0:00');
  refs.track = h('div', { class: 'track', role: 'slider', 'aria-label': 'Playback position', tabindex: '0' },
    h('div', { class: 'rail' }, h('div', { class: 'fillbar' })), h('div', { class: 'knob' }));
  seekable(refs.track);
  const cb = (cls, icon, label, fn) => h('button', { class: `cbtn ${cls}`, 'aria-label': label, onclick: fn, html: icon });
  refs.pp = cb('main', I.play, 'Play / pause', () => P.toggle());
  refs.undo = h('button', { class: 'cbtn sm', 'aria-label': 'Undo', onclick: () => A.undo(), html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>' });

  root = h('div', { class: 'swipemode', role: 'dialog', 'aria-label': 'Swipe mode' },
    h('div', { class: 'sm-top' },
      h('button', { class: 'ibtn', 'aria-label': 'Exit swipe mode', onclick: close }, '✕'),
      h('b', null, 'Swipe mode'),
      h('button', { class: 'ibtn', 'aria-label': 'Swipe mode settings', onclick: () => deps.openSettings('swipemode.'), html: I.gear })),
    refs.status,
    h('div', { class: 'sm-stage' }, refs.card, ...Object.values(refs.edges)),
    h('div', { class: 'sm-bottom' },
      h('div', { class: 'scrub' }, refs.cur, refs.track, refs.dur),
      h('div', { class: 'ctrls' }, refs.undo, cb('', I.prev, 'Previous', () => P.prev()), refs.pp, cb('', I.next, 'Next', () => P.next()), cb('sm', I.gear, 'Settings', () => deps.openSettings('swipemode.')))));
  gesture(refs.card);
}

function renderEdges() {
  if (!root) return;
  const arrows = { right: '', left: '', up: '↑ ', down: '↓ ' };
  for (const d of DIRS) {
    const a = actionFor(d);
    refs.edges[d].textContent = a === 'none' ? '' : `${arrows[d]}${nice(a)}`;
    refs.edges[d].className = `sm-edge e-${d} ${tone(a)}`;
  }
}

let lastKey = '';
function render() {
  if (!root) return;
  const t = P.state.track;
  refs.pp.innerHTML = P.state.isPlaying ? I.pause : I.play;
  refs.dur.textContent = fmtTime(t?.duration_ms || 0);
  refs.undo.disabled = !store.undoEntries().length;
  const members = t ? L.membership(t.id) : [];
  const liked = t ? L.isLiked(t.id) : undefined;
  const key = JSON.stringify([t?.id, members.map((m) => m.id), liked, store.get('swipemode.chips'), E.s.mode, E.s.phase, E.s.idx]);
  if (key === lastKey) return;
  lastKey = key;
  refs.title.textContent = t ? t.name : 'Nothing playing';
  refs.sub.textContent = t ? artistNames(t) : 'Start something in Spotify';
  const img = t?.album?.images?.[0]?.url;
  refs.art.replaceChildren(img ? h('img', { src: img, alt: 'Album art', draggable: 'false' }) : h('div', { class: 'art-empty' }, 'Open Spotify and press play.'));
  const chips = [];
  if (t && store.get('swipemode.chips')) {
    if (liked) chips.push(h('span', { class: 'chip in' }, '♥ ', h('span', null, 'Liked')));
    for (const m of members) chips.push(h('span', { class: 'chip in' }, h('span', null, m.name)));
    if (!chips.length) chips.push(h('span', { class: 'sm-none' }, 'in no playlists'));
  }
  refs.chips.replaceChildren(...chips);
  // Flight status line
  refs.status.className = `sm-status ${E.s.phase === 'decision' ? 'decide' : ''}`;
}

function tick() {
  const t = P.state.track;
  if (!t || !refs.track || refs.track.drag) return;
  const pos = P.position();
  refs.track.style.setProperty('--p', pos / t.duration_ms);
  refs.cur.textContent = fmtTime(pos);
  if (E.s.mode === 'flight' || E.s.mode === 'taster') {
    const left = E.decisionLeftMs();
    refs.status.textContent = E.s.phase === 'decision'
      ? `Decide! ${left == null ? 'take your time' : Math.ceil(left / 1000) + 's'}`
      : `Sampling ${Math.min(E.s.idx + 1, E.s.plan.length)}/${E.s.plan.length}`;
  } else refs.status.textContent = '';
}

function seekable(track) {
  const at = (e) => { const r = track.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const prev = (f) => { track.style.setProperty('--p', f); const t = P.state.track; if (t) refs.cur.textContent = fmtTime(f * t.duration_ms); };
  track.addEventListener('pointerdown', (e) => { track.drag = true; track.setPointerCapture(e.pointerId); prev(at(e)); });
  track.addEventListener('pointermove', (e) => track.drag && prev(at(e)));
  track.addEventListener('pointerup', (e) => { if (!track.drag) return; track.drag = false; const t = P.state.track; if (t) P.seek(at(e) * t.duration_ms); });
}

function gesture(card) {
  let s = null;
  const dirOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  card.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    s = { x: e.clientX, y: e.clientY, id: e.pointerId };
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none';
  });
  card.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    const dir = dirOf(dx, dy), a = actionFor(dir), need = store.get('swipemode.threshold');
    const frac = clamp(Math.max(Math.abs(dx), Math.abs(dy)) / need, 0, 1);
    card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx * 0.05}deg)`;
    const on = a !== 'none' && frac > 0.2;
    refs.stamp.textContent = on ? (STAMP[a] || nice(a).toUpperCase()) : '';
    refs.stamp.className = `sm-stamp ${on ? 'show ' + tone(a) : ''} ${frac >= 1 && a !== 'none' ? 'ready' : ''}`;
    refs.stamp.style.setProperty('--f', frac);
  });
  const end = (e, cancel) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    s = null;
    refs.stamp.className = 'sm-stamp';
    const dir = dirOf(dx, dy), a = actionFor(dir);
    const go = !cancel && a !== 'none' && Math.max(Math.abs(dx), Math.abs(dy)) >= store.get('swipemode.threshold');
    if (!go) { card.style.transition = 'transform .25s cubic-bezier(.3,1.4,.5,1)'; card.style.transform = ''; return; }
    buzz(a === 'banish' ? [20, 40, 20] : 14);
    if (advances(a)) {
      const far = { right: [140, 0], left: [-140, 0], up: [0, -120], down: [0, 120] }[dir];
      card.style.transition = 'transform .22s ease-in, opacity .22s';
      card.style.transform = `translate(${far[0]}vw, ${far[1]}vh) rotate(${far[0] * 0.2}deg)`;
      card.style.opacity = '0';
      setTimeout(() => {
        perform(a);
        card.style.transition = 'none'; card.style.transform = ''; card.style.opacity = '0';
        void card.offsetWidth;
        card.style.transition = 'opacity .3s .15s'; card.style.opacity = '1';
      }, 230);
    } else {
      card.style.transition = 'transform .25s cubic-bezier(.3,1.4,.5,1)'; card.style.transform = '';
      perform(a);
    }
  };
  card.addEventListener('pointerup', (e) => end(e, false));
  card.addEventListener('pointercancel', (e) => end(e, true));
}
