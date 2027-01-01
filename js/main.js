import * as auth from './auth.js';
import * as store from './store.js';
import * as P from './player.js';
import * as L from './library.js';
import * as A from './actions.js';
import * as E from './engine.js';
import * as sync from './sync.js';
import * as UI from './ui.js';
import * as SM from './swipemode.js';
import { openSettings } from './settings-ui.js';
import { installKeys, installDeepLinks, setDispatcher } from './input.js';
import { installTiles } from './tiles.js';
import { $, buzz } from './util.js';

const app = $('#app');
installTiles();
let settingsEl = null;
let mainRoot = null;

// ---------- appearance from settings
function applyLook() {
  const d = document.documentElement;
  d.dataset.theme = store.get('ui.theme');
  d.dataset.palette = store.get('ui.palette');
  d.dataset.motion = store.get('ui.motion');
  d.style.setProperty('--drift', store.get('ui.driftSec') + 's');
  d.style.setProperty('--grain', store.get('ui.grain') / 100);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', store.get('ui.theme') === 'paper' ? '#efe6cd' : '#0b1233');
}

// ---------- banish confirmation
let armedUntil = 0;
let armTimer = null;
function requestBanish(source) {
  const mode = store.get('banish.confirm');
  const now = Date.now();
  if (source === 'hold' || mode === 'off') return A.banish();
  if (now < armedUntil) { disarm(); return A.banish(); }
  if (source === 'button' && mode === 'hold') { UI.toast('Press and hold to banish', { kind: 'warn' }); return; }
  armedUntil = now + 3500;
  UI.setArmed(true);
  UI.toast('Banish this song?', { kind: 'banish', ms: 3500, action: { label: 'Confirm banish', danger: true, fn: () => { disarm(); A.banish(); } } });
  armTimer = setTimeout(disarm, 3500);
}
function disarm() { armedUntil = 0; clearTimeout(armTimer); UI.setArmed(false); }

// ---------- flight on/off (synced, one device owns the engine)
function setFlight(on) {
  store.set('x.flight', { on, owner: on ? store.deviceId() : null, ownerName: on ? store.deviceName() : '' });
}
function syncEngine() {
  const fl = store.get('x.flight');
  const mine = store.get('x.power') && fl.on && fl.owner === store.deviceId();
  if (mine && E.s.mode !== 'flight') { E.start('flight'); wakeLock(true); }
  else if (!mine && E.s.mode === 'flight') { E.stop(); wakeLock(false); }
}

let lock = null;
async function wakeLock(on) {
  try {
    if (on && store.get('playback.keepAwake') && navigator.wakeLock) lock = await navigator.wakeLock.request('screen');
    else { await lock?.release(); lock = null; }
  } catch { /* unsupported or denied */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && E.s.mode === 'flight') wakeLock(true); });

// ---------- action dispatcher (buttons, keys, swipes, deep links)
function run(action, source = 'button') {
  const power = store.get('x.power');
  if (!power && !['power', 'settings', 'help', 'escape'].includes(action)) return;
  const modal = !!document.querySelector('.scrim, .settings');
  if (modal && source === 'key' && !['escape', 'help', 'power', 'undo'].includes(action)) return;
  switch (action) {
    case 'escape': if (!UI.closeTop()) { if (settingsEl?.isConnected) settingsEl.close(); else SM.close(); } break;
    case 'swipemode': if (SM.isOpen()) SM.close(); else SM.open({ run, setFlight, openEnlist: UI.openEnlist, openSettings: showSettings }); break;
    case 'playpause': P.toggle(); break;
    case 'next': P.next(); break;
    case 'prev': P.prev(); break;
    case 'keep': A.keep(); break;
    case 'banish': requestBanish(source); break;
    case 'enlist': A.enlistQuick().then((ok) => { if (!ok) UI.openEnlist(); }); break;
    case 'enlistMenu': UI.openEnlist(); break;
    case 'flight': setFlight(!store.get('x.flight').on); break;
    case 'flightTakeover': setFlight(true); break;
    case 'taster': if (E.s.mode === 'taster') E.stop(); else if (!E.startTaster()) UI.toast('Nothing playing'); break;
    case 'undo': A.undo(); break;
    case 'shuffle': P.setShuffle(!P.state.shuffle); break;
    case 'repeat': P.cycleRepeat(); break;
    case 'seekFwd': P.seekBy(10000); break;
    case 'seekBack': P.seekBy(-10000); break;
    case 'full': E.full(); break;
    case 'replay': E.replay(); break;
    case 'power': togglePower(); break;
    case 'devices': UI.openDevices(); break;
    case 'settings': showSettings(); break;
    case 'help': UI.openHelp(); break;
    default: break;
  }
  if (source !== 'hold' && source !== 'key') buzz(8);
  UI.render();
}

function togglePower() {
  const on = !store.get('x.power');
  store.set('x.power', on);
  if (!on) setFlight(false);
}
function showSettings(focus) {
  const f = typeof focus === 'string' ? focus : undefined;
  if (settingsEl?.isConnected) { settingsEl.close(); if (!f) return; }
  settingsEl = openSettings({ toast: UI.toast, onClose: () => UI.render(), focus: f });
}

// ---------- boot
async function showLogin(error) {
  app.replaceChildren(UI.loginScreen({ error, redirect: auth.redirectUri(), onLogin: () => auth.beginLogin().catch((e) => showLogin(e.message)) }));
}

async function boot() {
  applyLook();
  let st;
  try { st = await auth.handleCallback(); } catch (e) { return showLogin(e.message); }
  if (st !== 'logged-in') return showLogin();
  mountMain();
}

function mountMain() {
  mainRoot = UI.buildMain({ run, openSettings: () => showSettings() });
  app.replaceChildren(mainRoot);
  setDispatcher(run);
  installKeys();
  installDeepLinks((a) => setTimeout(() => run(a, 'link'), 600));
  A.actions.on('done', () => UI.render());

  store.onChange((keys, meta) => {
    applyLook();
    if (keys.includes('x.power')) applyPower();
    if (keys.includes('x.flight') || keys.includes('x.power') || meta?.remote) syncEngine();
    UI.render();
  });
  P.player.on('change', async () => {
    UI.render();
    const t = P.state.track;
    if (t) L.loadLiked(t);
  });
  L.library.on('change', () => UI.render());
  E.engine.on('change', () => UI.render());
  sync.sync.on('status', () => UI.render());

  applyPower();
  boot2();
}

async function boot2() {
  try {
    await L.init();
  } catch (e) {
    if (/invalid_grant|Not logged in|refresh/i.test(e.message)) { auth.logout(); return showLogin('Session expired, please reconnect.'); }
    UI.toast('Could not load Spotify profile: ' + e.message, { kind: 'error' });
  }
  sync.start();
  syncEngine();
  setInterval(() => { UI.tickUI(); E.tick(); }, 250);
}

function applyPower() {
  const on = store.get('x.power');
  if (on) P.startPolling(); else { P.stopPolling(); E.stop(); SM.close(); }
  document.body.classList.toggle('is-off', !on);
}

boot();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.__spotclean = { run, store, P, L, E }; // handy for debugging in the console
