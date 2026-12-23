// Settings + shared state. Shared keys are LWW-merged across devices; local keys stay here.
import { SCHEMA, LOCAL_KEYS } from './settings-schema.js';
import { Emitter, clock, uid } from './util.js';
import { mergeDocs, pruneTombstones } from './merge.js';

const SK = 'spotclean.shared.v1';
const LK = 'spotclean.local.v1';
export const bus = new Emitter();

const DEFAULTS = Object.fromEntries(SCHEMA.map((s) => [s.key, s.default]));
Object.assign(DEFAULTS, {
  'x.power': true,
  'x.flight': { on: false, owner: null, ownerName: '' },
  'l.clientId': '',
  'l.deviceId': '',
});
const isLocal = (k) => LOCAL_KEYS.has(k) || k.startsWith('l.');

const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
let shared = load(SK);
let local = load(LK);
if (!local['l.deviceId']) { local['l.deviceId'] = uid(); localStorage.setItem(LK, JSON.stringify(local)); }

let tSave;
const flush = () => {
  clearTimeout(tSave);
  localStorage.setItem(SK, JSON.stringify(shared));
  localStorage.setItem(LK, JSON.stringify(local));
};
const persist = () => { clearTimeout(tSave); tSave = setTimeout(flush, 150); };
globalThis.addEventListener?.('pagehide', flush);

export function get(key) {
  if (isLocal(key)) return key in local ? local[key] : DEFAULTS[key];
  return shared[key] ? shared[key][0] : DEFAULTS[key];
}
export const isDefault = (k) => JSON.stringify(get(k)) === JSON.stringify(DEFAULTS[k]);
export const defaultOf = (k) => DEFAULTS[k];

export function set(key, value, meta = {}) {
  if (isLocal(key)) local[key] = value;
  else shared[key] = [value, clock.now()];
  persist();
  if (key.startsWith('l.')) flush(); // e.g. client id: must survive an immediate redirect
  bus.emit('change', [key], meta);
}
export function setMany(obj, meta = {}) {
  for (const [k, v] of Object.entries(obj)) {
    if (isLocal(k)) local[k] = v; else shared[k] = [v, clock.now()];
  }
  persist();
  bus.emit('change', Object.keys(obj), meta);
}
export const reset = (key) => set(key, structuredClone(DEFAULTS[key]));
export function resetAll() {
  const keys = SCHEMA.map((s) => s.key);
  setMany(Object.fromEntries(keys.map((k) => [k, structuredClone(DEFAULTS[k])])));
}

export const onChange = (fn) => bus.on('change', fn);
export const deviceId = () => local['l.deviceId'];
export function deviceName() {
  return get('device.name') || (/iPhone|Android|Mobile/i.test(navigator.userAgent) ? 'Phone' : 'Computer');
}

// ---- cross-device document
export const getDoc = () => shared;
export function applyRemote(doc) {
  const { doc: merged, changed } = mergeDocs(shared, doc);
  if (!changed.length && Object.keys(merged).length === Object.keys(shared).length) return [];
  shared = merged;
  persist();
  if (changed.length) bus.emit('change', changed, { remote: true });
  return changed;
}

// ---- undo history: one shared key per entry so concurrent devices merge cleanly
export function undoEntries() {
  return Object.entries(shared)
    .filter(([k, [v]]) => k.startsWith('u.') && v)
    .map(([, [v]]) => v)
    .sort((a, b) => b.at - a.at);
}
export function pushUndo(entry) {
  entry.id = entry.id || uid();
  entry.at = entry.at || clock.now();
  shared[`u.${entry.id}`] = [entry, clock.now()];
  const max = get('undo.max');
  undoEntries().slice(max).forEach((e) => { shared[`u.${e.id}`] = [null, clock.now()]; });
  pruneTombstones(shared, clock.now());
  persist();
  bus.emit('change', [`u.${entry.id}`], {});
  return entry;
}
export function updateUndo(entry) {
  shared[`u.${entry.id}`] = [entry, clock.now()];
  persist();
  bus.emit('change', [`u.${entry.id}`], {});
}
export function removeUndo(id) {
  shared[`u.${id}`] = [null, clock.now()];
  persist();
  bus.emit('change', [`u.${id}`], {});
}

// ---- backup
export function exportSettings() {
  const out = {};
  for (const s of SCHEMA) out[s.key] = get(s.key);
  return out;
}
export function importSettings(obj) {
  const ok = {};
  for (const s of SCHEMA) if (s.key in obj) ok[s.key] = obj[s.key];
  setMany(ok);
  return Object.keys(ok).length;
}
