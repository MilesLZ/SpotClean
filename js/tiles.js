// Azulejo tile motifs, used as CSS masks so the gradient "ink" shows through them.
const M = (inner) => `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><g fill='#000' stroke='#000'>${inner}</g></svg>`;
const ring = (r, w = 2) => `<circle cx='20' cy='20' r='${r}' fill='none' stroke-width='${w}'/>`;

export const MOTIFS = {
  star: M(`<path d='M20 1 26 14 39 20 26 26 20 39 14 26 1 20 14 14Z' stroke='none'/><rect x='9' y='9' width='22' height='22' transform='rotate(45 20 20)' fill='none' stroke-width='1.6'/>`),
  quatre: M(`<circle cx='20' cy='11' r='7' stroke='none'/><circle cx='20' cy='29' r='7' stroke='none'/><circle cx='11' cy='20' r='7' stroke='none'/><circle cx='29' cy='20' r='7' stroke='none'/><circle cx='20' cy='20' r='3' fill='none' stroke-width='1.5'/>`),
  lattice: M(`<path d='M20 2 38 20 20 38 2 20Z' fill='none' stroke-width='2'/><path d='M20 10 30 20 20 30 10 20Z' stroke='none'/><circle cx='0' cy='0' r='4' stroke='none'/><circle cx='40' cy='0' r='4' stroke='none'/><circle cx='0' cy='40' r='4' stroke='none'/><circle cx='40' cy='40' r='4' stroke='none'/>`),
  flower: M(`${[0, 60, 120].map((a) => `<ellipse cx='20' cy='20' rx='15' ry='5.5' transform='rotate(${a} 20 20)' stroke='none'/>`).join('')}<circle cx='20' cy='20' r='4' fill='#fff' stroke='none' style='mix-blend-mode:destination-out'/>`),
  cross: M(`<path d='M16 2h8v14h14v8H24v14h-8V24H2v-8h14Z' stroke='none'/><circle cx='20' cy='20' r='3' style='mix-blend-mode:destination-out' fill='#fff' stroke='none'/>`),
  rings: M(`${ring(18)}${ring(12)}${ring(6)}<circle cx='20' cy='20' r='2' stroke='none'/>`),
  scallop: M(`<path d='M0 20a10 10 0 0 1 20 0a10 10 0 0 1 20 0' fill='none' stroke-width='2'/><path d='M0 40a10 10 0 0 1 20 0a10 10 0 0 1 20 0' fill='none' stroke-width='2'/><circle cx='10' cy='30' r='3' stroke='none'/><circle cx='30' cy='30' r='3' stroke='none'/><circle cx='10' cy='10' r='3' stroke='none'/><circle cx='30' cy='10' r='3' stroke='none'/>`),
  leaf: M(`<path d='M20 3C30 12 30 28 20 37 10 28 10 12 20 3Z' stroke='none'/><path d='M3 20C12 10 28 10 37 20 28 30 12 30 3 20Z' fill='none' stroke-width='2'/>`),
};

const uri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

export function installTiles() {
  const root = document.documentElement.style;
  for (const [k, svg] of Object.entries(MOTIFS)) root.setProperty(`--m-${k}`, uri(svg));
}

/** Which motif each control wears (pairs: primary mask, offset misregistered second pass). */
export const TILE_FOR = {
  banish: ['cross', 'lattice'], keep: ['flower', 'quatre'], enlist: ['quatre', 'star'], undo: ['scallop', 'rings'],
  taster: ['leaf', 'flower'], flight: ['star', 'lattice'], play: ['rings', 'star'], chip: ['lattice', 'cross'],
};
