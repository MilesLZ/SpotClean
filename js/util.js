// Tiny shared helpers. No dependencies.

export class Emitter {
  #m = new Map();
  on(evt, fn) {
    let set = this.#m.get(evt);
    if (!set) this.#m.set(evt, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }
  emit(evt, ...args) {
    this.#m.get(evt)?.forEach((fn) => {
      try { fn(...args); } catch (e) { console.error(e); }
    });
  }
}

// Swappable clock so the engine can be tested deterministically.
export const clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const sleep = (ms) => clock.sleep(ms);
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function fmtTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

/** Hyperscript-ish DOM builder. h('div', {class:'x', onclick}, 'text', child) */
export function h(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) (sk.startsWith('--') ? node.style.setProperty(sk, sv) : (node.style[sk] = sv));
    }
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function artistNames(track) {
  return (track?.artists || []).map((a) => a.name).join(', ');
}

export function buzz(pattern = 12) {
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}
