// Last-writer-wins merge of flat key -> [value, timestamp] documents.
// Shared by the browser app and the sync worker, so keep it dependency-free.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {Record<string,[any,number]>} base
 * @param {Record<string,[any,number]>} incoming
 * @returns {{doc: Record<string,[any,number]>, changed: string[]}}
 */
export function mergeDocs(base, incoming) {
  const doc = { ...(base || {}) };
  const changed = [];
  for (const [key, entry] of Object.entries(incoming || {})) {
    if (!Array.isArray(entry) || typeof entry[1] !== 'number') continue;
    const cur = doc[key];
    if (!cur || entry[1] > cur[1]) {
      doc[key] = entry;
      if (!cur || !same(cur[0], entry[0])) changed.push(key);
    }
  }
  return { doc, changed };
}

/** Drop tombstones (null values on undo entries) older than maxAgeMs. */
export function pruneTombstones(doc, now, maxAgeMs = 7 * 864e5) {
  let n = 0;
  for (const [k, [v, ts]] of Object.entries(doc)) {
    if (v === null && now - ts > maxAgeMs) { delete doc[k]; n++; }
  }
  return n;
}
