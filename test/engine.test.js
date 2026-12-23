import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from './sim.js';

// ---- browser shims (modules touch localStorage/document at import)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.document = { addEventListener() {}, hidden: false };
globalThis.location = { origin: 'http://x', pathname: '/', search: '' };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node' }, configurable: true });

const { clock } = await import('../js/util.js');
let T = 1_000_000;
clock.now = () => T;
clock.sleep = () => Promise.resolve();
const store = await import('../js/store.js');
const P = await import('../js/player.js');
const L = await import('../js/library.js');
const A = await import('../js/actions.js');
const E = await import('../js/engine.js');
const sp = await import('../js/spotify.js');
const { mergeDocs } = await import('../js/merge.js');

localStorage.setItem('spotclean.tokens', JSON.stringify({ access_token: 'x', refresh_token: 'r', expires_at: Date.now() + 1e9 }));

let sim;
async function fresh(opts = {}) {
  sp._resetModes(); L._resetCaches();
  sim = createSim({ now: () => T, ...opts });
  globalThis.fetch = sim.fetch;
  E.stop();
  store.resetAll();
  store.set('x.flight', { on: false, owner: null, ownerName: '' });
  for (const e of store.undoEntries()) store.removeUndo(e.id);
  L.lib.tracks.clear(); L.lib.snapshots = {}; L.lib.playlists = [];
  await L.init();
  await L.refreshAll({ force: true });
  await P.refresh();
}
async function step(ms = 250) { T += ms; await P.refresh(); await E.tick(); }
async function run(sec) { for (let i = 0; i < sec * 4; i++) await step(250); }

test('mergeDocs: last writer wins per key', () => {
  const a = { x: [1, 10], y: [2, 10] };
  const { doc, changed } = mergeDocs(a, { x: [9, 5], y: [3, 20], z: [4, 1] });
  assert.deepEqual(doc, { x: [1, 10], y: [3, 20], z: [4, 1] });
  assert.deepEqual(changed.sort(), ['y', 'z']);
});

test('buildPlan clamps snippets inside the song', () => {
  const plan = E.buildPlan(200000, [{ at: 20, len: 10 }, { at: 99, len: 10 }]);
  assert.equal(plan[0].startMs, 40000);
  assert.equal(plan[0].endMs, 50000);
  assert.ok(plan[1].endMs <= 200000 - 300 && plan[1].endMs - plan[1].startMs >= 9000);
});

test('library index + membership (modern endpoints)', async () => {
  await fresh();
  assert.deepEqual(L.membership('t0').map((p) => p.id).sort(), ['p1', 'p2', 'p5']); // p6 read-only not scanned by default
});

test('library falls back to legacy endpoints', async () => {
  await fresh({ legacy: true });
  assert.ok(L.membership('t0').length >= 3);
  await A.keep();
  assert.ok(sim.state.liked.has('t0'));
});

test('flight: samples 20/60/80%, pauses to decide, skips on timeout, continues', async () => {
  await fresh();
  E.start('flight');
  await run(2);
  assert.equal(E.s.phase, 'snippet');
  assert.ok(Math.abs(sim.position() - (40000 + 2000)) < 2500, `pos ${sim.position()}`);
  await run(10); // into snippet 2
  assert.equal(E.s.idx, 1);
  assert.ok(sim.position() > 119000, `pos ${sim.position()}`);
  await run(10);
  assert.equal(E.s.idx, 2);
  assert.ok(sim.position() > 159000);
  await run(11);
  assert.equal(E.s.phase, 'decision');
  assert.equal(sim.state.playing, false, 'paused for the decision');
  await run(15);
  assert.equal(E.s.phase, 'decision', 'still deciding at ~18s');
  await run(5);
  assert.equal(sim.state.queue[sim.state.idx], 't1', 'timed out -> skipped');
  await run(2);
  assert.equal(E.s.trackId, 't1');
  assert.equal(E.s.phase, 'snippet');
  assert.ok(sim.state.playing);
});

test('flight: keep during decision likes, moves on and keeps sampling', async () => {
  await fresh();
  E.start('flight');
  await run(45);
  assert.equal(E.s.phase, 'decision');
  await A.keep({ skip: false });
  await run(2);
  assert.ok(sim.state.liked.has('t0'));
  assert.equal(sim.state.queue[sim.state.idx], 't1');
  assert.equal(E.s.phase === 'snippet' || E.s.phase === 'seeking', true);
});

test('flight: timeout can banish instead of skip', async () => {
  await fresh();
  store.set('flight.onTimeout', 'banish');
  store.set('flight.decisionSec', 5);
  E.start('flight');
  await run(45 + 6);
  assert.equal(sim.state.playlists.find((p) => p.id === 'p1').tracks.has('t0'), false);
  assert.equal(sim.state.playlists.find((p) => p.id === 'p6').tracks.has('t0'), true, 'read-only untouched');
  assert.equal(sim.state.queue[sim.state.idx], 't1');
});

test('flight: custom snippet list and zero decision time waits forever', async () => {
  await fresh();
  store.set('flight.snippets', [{ at: 50, len: 5 }]);
  store.set('flight.decisionSec', 0);
  E.start('flight');
  await run(12);
  assert.equal(E.s.phase, 'decision');
  await run(120);
  assert.equal(E.s.phase, 'decision');
  assert.equal(sim.state.queue[sim.state.idx], 't0');
});

test('flight: auto-skips already-liked songs when enabled', async () => {
  await fresh();
  sim.state.idx = 5; sim.state.pos = 0; sim.state.t0 = T; // t5 is liked
  await P.refresh();
  store.set('flight.skipLiked', true);
  E.start('flight');
  await run(3);
  assert.equal(sim.state.queue[sim.state.idx], 't6');
  assert.equal(E.s.trackId, 't6');
});

test('banish: removes from editable playlists, verifies, skips, and undo restores', async () => {
  await fresh();
  await A.banish();
  const pl = (id) => sim.state.playlists.find((p) => p.id === id).tracks;
  assert.equal(pl('p1').has('t0'), false);
  assert.equal(pl('p2').has('t0'), false);
  assert.equal(pl('p5').has('t0'), false);
  assert.equal(pl('p6').has('t0'), true);
  assert.equal(sim.state.queue[sim.state.idx], 't1');
  assert.equal(store.undoEntries()[0].type, 'banish');
  await A.undo();
  assert.equal(pl('p1').has('t0'), true);
  assert.equal(pl('p2').has('t0'), true);
  assert.equal(sim.state.queue[sim.state.idx], 't0', 'undo returns to the song');
  assert.equal(store.undoEntries().length, 0);
});

test('banish respects the protect list', async () => {
  await fresh();
  store.set('banish.protect', ['p1']);
  await A.banish({ skip: false });
  assert.equal(sim.state.playlists.find((p) => p.id === 'p1').tracks.has('t0'), true);
  assert.equal(sim.state.playlists.find((p) => p.id === 'p2').tracks.has('t0'), false);
});

test('keep + follow-ups, then undo', async () => {
  await fresh();
  store.set('keep.removeFrom', 'selected');
  store.set('keep.removeList', ['p1']);
  store.set('keep.skipAfter', true);
  await A.keep();
  assert.ok(sim.state.liked.has('t0'));
  assert.equal(sim.state.playlists.find((p) => p.id === 'p1').tracks.has('t0'), false);
  assert.equal(sim.state.queue[sim.state.idx], 't1');
  await A.undo();
  assert.equal(sim.state.liked.has('t0'), false);
  assert.equal(sim.state.playlists.find((p) => p.id === 'p1').tracks.has('t0'), true);
});

test('enlist: checklist toggles coalesce into one undo entry', async () => {
  await fresh();
  await A.setMembership('p3', true);
  await A.setMembership('p4', true);
  assert.equal(store.undoEntries().length, 1);
  await A.undo();
  const has = (id) => sim.state.playlists.find((p) => p.id === id).tracks.has('t0');
  assert.equal(has('p3'), false);
  assert.equal(has('p4'), false);
});

test('taster: only this song, then resumes where you were', async () => {
  await fresh();
  store.set('taster.useFlight', false);
  store.set('taster.snippets', [{ at: 50, len: 4 }]);
  store.set('taster.decisionSec', 5);
  store.set('taster.onTimeout', 'resume');
  sim.state.pos = 30000; sim.state.t0 = T; await P.refresh();
  assert.ok(E.startTaster());
  await run(3);
  assert.equal(E.s.mode, 'taster');
  assert.ok(Math.abs(sim.position() - 102000) < 3000, `pos ${sim.position()}`);
  await run(3);
  assert.equal(E.s.phase, 'decision');
  await run(4);
  assert.equal(E.s.mode, 'off', 'taster ended');
  assert.equal(sim.state.playing, true);
  assert.ok(Math.abs(sim.position() - 30000) < 8000, `resumed near origin, pos ${sim.position()}`);
  assert.equal(sim.state.queue[sim.state.idx], 't0');
});

test('taster does not carry over to the next song', async () => {
  await fresh();
  E.startTaster();
  await run(2);
  await P.next();
  await run(2);
  assert.equal(E.s.mode, 'off');
});

test('manual skip during flight restarts sampling on the new song', async () => {
  await fresh();
  E.start('flight');
  await run(3);
  await P.next();
  await run(3);
  assert.equal(E.s.trackId, 't1');
  assert.equal(E.s.idx, 0);
  assert.ok(sim.position() > 39000 && sim.position() < 50000);
});
