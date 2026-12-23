// Searchable, schema-driven settings screen with presets and per-setting info + reset.
import * as store from './store.js';
import * as L from './library.js';
import * as auth from './auth.js';
import { SCHEMA, GROUPS, PRESETS, ACTIONS, BY_KEY } from './settings-schema.js';
import { startRecording } from './input.js';
import { h } from './util.js';

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function openSettings({ toast, onClose, focus }) {
  const q = h('input', { class: 'search', type: 'search', placeholder: 'Search settings…', 'aria-label': 'Search settings', style: { marginBottom: '8px' } });
  const body = h('div', { class: 'body' });
  const root = h('div', { class: 'settings', role: 'dialog', 'aria-label': 'Settings' },
    h('header', null, h('h2', null, 'Settings'), h('button', { class: 'ibtn', 'aria-label': 'Close settings', onclick: () => root.close() }, '✕')),
    h('div', { style: { padding: '0 14px' } }, q), body);
  document.body.append(root);
  const open = new Set(['banish', 'flight']);
  let snapshot = null;

  function close() { root.remove(); onClose?.(); }
  root.close = close;

  const matches = (s, needle) => !needle || `${s.label} ${s.info || ''} ${s.keywords || ''} ${s.group} ${s.key}`.toLowerCase().includes(needle);

  function control(s) {
    const v = store.get(s.key);
    const upd = (x) => { store.set(s.key, x); draw(); };
    switch (s.type) {
      case 'toggle': return h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!v), 'aria-label': s.label, onclick: () => upd(!v) });
      case 'number': {
        const i = h('input', { type: 'number', inputmode: 'numeric', min: s.min, max: s.max, step: s.step, value: v, 'aria-label': s.label });
        i.addEventListener('change', () => upd(Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, Number(i.value) || 0))));
        return h('span', null, i, s.unit && h('span', { class: 'unit' }, s.unit));
      }
      case 'select': case 'action': {
        const opts = s.type === 'action' ? ACTIONS.map((a) => ({ v: a.id, l: a.label })) : s.options;
        const sel = h('select', { 'aria-label': s.label }, opts.map((o) => h('option', { value: o.v, selected: o.v === v }, o.l)));
        sel.addEventListener('change', () => upd(sel.value));
        return sel;
      }
      case 'text': {
        const i = h('input', { type: 'text', value: v, placeholder: s.placeholder || '', 'aria-label': s.label, autocomplete: 'off', spellcheck: 'false' });
        i.addEventListener('change', () => upd(i.value.trim()));
        return i;
      }
      case 'shortcut': {
        const wrap = h('span', { class: 'plist' });
        const bs = String(v || '').split(',').filter(Boolean);
        for (const b of bs) wrap.append(h('button', { class: 'keycap', title: 'Click to remove', onclick: () => upd(bs.filter((x) => x !== b).join(',')) }, b + ' ✕'));
        const add = h('button', { class: 'keycap', onclick: () => { add.textContent = 'press a key…'; add.classList.add('rec'); startRecording((b) => { if (b && !bs.includes(b)) upd([...bs, b].join(',')); else draw(); }); } }, '+ key');
        wrap.append(add);
        return wrap;
      }
      default: return null;
    }
  }

  function bigControl(s) {
    const v = store.get(s.key);
    if (s.type === 'snippets') {
      const rows = v.map((sn, i) => {
        const set = (patch) => { const n = v.map((x, j) => (j === i ? { ...x, ...patch } : x)); store.set(s.key, n); };
        const at = h('input', { type: 'number', min: 0, max: 99, step: 1, value: sn.at, 'aria-label': `Snippet ${i + 1} position percent` });
        const len = h('input', { type: 'number', min: 1, max: 120, step: 1, value: sn.len, 'aria-label': `Snippet ${i + 1} length seconds` });
        at.addEventListener('change', () => set({ at: Math.min(99, Math.max(0, Number(at.value) || 0)) }));
        len.addEventListener('change', () => set({ len: Math.min(120, Math.max(1, Number(len.value) || 1)) }));
        return h('div', { class: 'snip' }, h('b', null, i + 1), h('label', null, 'starts at %', at), h('label', null, 'plays seconds', len),
          h('button', { class: 'ibtn', 'aria-label': `Remove snippet ${i + 1}`, onclick: () => { store.set(s.key, v.filter((_, j) => j !== i)); draw(); } }, '−'));
      });
      return h('div', { class: 'full' }, ...rows, h('button', { class: 'mini', style: { marginTop: '8px' }, onclick: () => { const last = v[v.length - 1] || { at: 10, len: 10 }; store.set(s.key, [...v, { at: Math.min(95, last.at + 10), len: last.len }]); draw(); } }, '+ Add snippet'));
    }
    if (s.type === 'playlists') {
      const sel = new Set(v);
      const pls = L.lib.playlists;
      const wrap = h('div', { class: 'full plist' });
      if (!pls.length) wrap.append(h('span', { class: 'empty' }, 'Playlists load after connecting…'));
      for (const p of pls) wrap.append(h('button', { class: `chip ${sel.has(p.id) ? 'in' : ''}`, 'aria-pressed': String(sel.has(p.id)), onclick: () => { sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id); store.set(s.key, [...sel]); draw(); } }, h('span', null, p.name)));
      return wrap;
    }
    return null;
  }

  function row(s) {
    const dep = s.enabledWhen && store.get(s.enabledWhen[0]) !== s.enabledWhen[1];
    const big = bigControl(s);
    const infoEl = h('div', { class: 'desc', hidden: true }, s.info);
    const r = h('div', { class: `set ${dep ? 'disabled' : ''}`, dataset: { key: s.key } },
      h('div', { class: 'name' }, s.label,
        !store.isDefault(s.key) && h('span', { class: 'modded', title: 'Changed from default' }),
        s.info && h('button', { class: 'info', 'aria-label': `About ${s.label}`, onclick: () => { infoEl.hidden = !infoEl.hidden; } }, 'i'),
        !store.isDefault(s.key) && h('button', { class: 'reset', onclick: () => { store.reset(s.key); draw(); } }, 'reset')),
      big ? null : control(s), s.info && infoEl, big);
    return r;
  }

  function presetsBlock() {
    return h('div', null,
      h('h3', { style: { font: '900 20px Georgia, serif', fontStyle: 'italic', margin: '8px 0' } }, 'Presets'),
      h('div', { class: 'presets' }, PRESETS.map((p) => {
        const info = h('small', { hidden: true }, p.info, h('br'), h('br'), Object.entries(p.values).filter(([k]) => BY_KEY[k] && p.id !== 'balanced').map(([k, val]) => `${BY_KEY[k].label}: ${Array.isArray(val) ? val.map((x) => `${x.at}%×${x.len}s`).join(' ') : val}`).join(' · '));
        return h('div', { class: 'preset' },
          h('div', { class: 'pr' }, h('b', null, `${p.emoji} ${p.name}`), h('button', { class: 'info', 'aria-label': `About ${p.name}`, onclick: () => { info.hidden = !info.hidden; } }, 'i')),
          info,
          h('button', { class: 'mini', onclick: () => {
            const prev = Object.fromEntries(Object.keys(p.values).map((k) => [k, store.get(k)]));
            store.setMany(p.values); draw();
            toast(`Applied “${p.name}”`, { action: { label: 'Revert', fn: () => { store.setMany(prev); draw(); } }, ms: 8000 });
          } }, 'Apply'));
      })));
  }

  function dataBlock() {
    const file = h('input', { type: 'file', accept: 'application/json', hidden: true });
    file.addEventListener('change', async () => { try { const n = store.importSettings(JSON.parse(await file.files[0].text())); toast(`Imported ${n} settings`); draw(); } catch { toast('Not a valid settings file', { kind: 'error' }); } });
    return h('div', { class: 'group' }, h('h3', null, 'Data & account'),
      h('div', { class: 'set' }, h('div', { class: 'name' }, 'Spotify Client ID'), h('input', { type: 'text', value: store.get('l.clientId'), onchange: (e) => store.set('l.clientId', e.target.value.trim()) })),
      h('div', { class: 'set' }, h('div', { class: 'name' }, 'Redirect URI to register'), h('code', null, auth.redirectUri())),
      h('div', { class: 'plist', style: { padding: '12px 0' } },
        h('button', { class: 'mini', onclick: () => { L.refreshAll({ force: true }); toast('Rescanning playlists…'); } }, 'Rescan playlists'),
        h('button', { class: 'mini', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(store.exportSettings(), null, 2)], { type: 'application/json' })), download: 'spotclean-settings.json' }); a.click(); } }, 'Export settings'),
        h('button', { class: 'mini', onclick: () => file.click() }, 'Import settings'), file,
        h('button', { class: 'mini', onclick: () => { if (confirm('Reset every setting to default?')) { store.resetAll(); draw(); } } }, 'Reset all'),
        h('button', { class: 'mini', onclick: () => { auth.logout(); location.reload(); } }, 'Log out')));
  }

  function draw() {
    const needle = q.value.trim().toLowerCase();
    const scroll = body.scrollTop;
    const parts = [];
    if (!needle) parts.push(presetsBlock());
    for (const g of GROUPS) {
      const items = SCHEMA.filter((s) => s.group === g.id && matches(s, needle));
      if (!items.length) continue;
      const isOpen = needle || open.has(g.id);
      parts.push(h('section', { class: 'group' },
        h('h3', { onclick: () => { open.has(g.id) ? open.delete(g.id) : open.add(g.id); draw(); }, role: 'button', 'aria-expanded': String(!!isOpen), tabindex: '0',
          onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } }, g.title, h('small', null, isOpen ? g.blurb : `${items.length} settings ▸`)),
        isOpen && items.map(row)));
    }
    if (!needle || 'data account client log out export import'.includes(needle)) parts.push(dataBlock());
    if (needle && parts.length === 0) parts.push(h('div', { class: 'empty' }, 'No settings match.'));
    body.replaceChildren(...parts);
    body.scrollTop = scroll;
  }
  q.addEventListener('input', draw);
  const offLib = L.library.on('change', () => { if (!root.contains(document.activeElement) || document.activeElement === document.body) draw(); });
  const origClose = close;
  root.close = () => { offLib(); origClose(); };
  draw();
  if (focus) { q.value = focus; draw(); }
  return root;
}
