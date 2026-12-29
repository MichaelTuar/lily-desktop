// Lily's sketchbook — tiny hand-drawn doodles, generated procedurally as
// inline SVG. Zero GPU, zero image model, zero network, zero stored files:
// a doodle is just an allowlisted id ("cat", "rain", ...) drawn from the
// shapes below with document.createElementNS. That keeps the chat CSP intact
// (no innerHTML, no model-authored markup) and makes doodles tiny in history
// ("[doodle:cat]") and in prompts.

export const DOODLES = [
  ['rain', 'rain'],
  ['heart', 'heart'],
  ['cat', 'kitty'],
  ['coffee', 'coffee'],
  ['us', 'us'],
  ['star', 'star'],
  ['moon', 'moon'],
  ['flower', 'flower'],
  ['book', 'book'],
  ['cloud', 'sleepy cloud'],
  ['sun', 'sun'],
  ['leaf', 'leaf'],
  ['tea', 'tea'],
];

export const DOODLE_IDS = DOODLES.map((d) => d[0]);
const DOODLE_LABEL = new Map(DOODLES);
const SVG_NS = 'http://www.w3.org/2000/svg';

// Each shape: [tag, attrs]. Paths use a 64x64 box with round caps/joins and
// currentColor so doodles inherit the bubble/text color (light or dark UI).
//   c = currentColor stroke (drawn line)
//   s = soft stroke (lighter accent line)
//   f = filled accent shape (currentColor at 0.85)
//   d = solid little dot
const SHAPES = {
  rain: [
    ['path', { d: 'M16 31 Q9 31 10 24 Q11 16 20 17 Q24 8 35 11 Q44 8 47 18 Q56 19 54 27 Q53 32 46 31 Z', c: 1 }],
    ['path', { d: 'M22 37 l-3 7 M31 38 l-3 7 M40 37 l-3 7', s: 1 }],
    ['path', { d: 'M27 48 l-3 6 M36 49 l-3 6', s: 1 }],
    ['path', { d: 'M17 56 Q24 59 31 56', s: 1 }],
  ],
  heart: [
    ['path', { d: 'M32 53 C10 39 11 20 23 17 C28 16 31 20 32 25 C33 20 36 16 41 17 C53 20 54 39 32 53 Z', f: 1 }],
    ['path', { d: 'M32 53 C10 39 11 20 23 17 C28 16 31 20 32 25 C33 20 36 16 41 17 C53 20 54 39 32 53 Z', c: 1 }],
    ['path', { d: 'M21 25 Q20 31 23 36', s: 1 }],
  ],
  cat: [
    ['path', { d: 'M18 29 L16 11 L27 21 Q32 19 37 21 L48 11 L46 29 Q51 41 41 48 Q32 53 23 48 Q13 41 18 29 Z', c: 1 }],
    ['circle', { cx: 26, cy: 34, r: 1.8, solid: 1 }],
    ['circle', { cx: 38, cy: 34, r: 1.8, solid: 1 }],
    ['path', { d: 'M30 39 l2 2 l2 -2', c: 1 }],
    ['path', { d: 'M29 43 Q32 45.5 35 43', c: 1 }],
    ['path', { d: 'M18 38 L9 36 M18 42 L9 43 M46 38 L55 36 M46 42 L55 43', s: 1 }],
    ['path', { d: 'M22 25 L21 21 M26 23 L26 19', s: 1 }],
  ],
  coffee: [
    ['path', { d: 'M15 26 L17 48 Q17 53 23 53 L41 53 Q46 53 46 48 L49 26 Z', c: 1 }],
    ['path', { d: 'M49 31 Q59 31 58 39 Q57 47 48 44', c: 1 }],
    ['path', { d: 'M18 31 L48 31', s: 1 }],
    ['path', { d: 'M25 21 Q22 16 26 12 M34 21 Q31 16 35 11 M42 21 Q39 16 43 12', s: 1 }],
  ],
  us: [
    ['circle', { cx: 20, cy: 22, r: 6, c: 1 }],
    ['path', { d: 'M20 28 L20 44 M20 33 L11 38 M20 33 L30 38 M20 44 L14 55 M20 44 L26 55', c: 1 }],
    ['circle', { cx: 44, cy: 22, r: 6, c: 1 }],
    ['path', { d: 'M44 28 L44 44 M44 33 L34 38 M44 33 L53 38 M44 44 L38 55 M44 44 L50 55', c: 1 }],
    ['path', { d: 'M32 14 C28 11 20 12 20 12', s: 1 }],
    ['path', { d: 'M32 15 C30 12 31 8 33.5 9.5 C36 8 37 12 32 15 Z', f: 1 }],
  ],
  star: [
    ['path', { d: 'M32 8 Q34 9 35 12 L39 23 L51 24 Q55 24 52 27 L43 35 L46 48 Q47 52 43 49 L32 42 L21 49 Q17 52 18 48 L21 35 L12 27 Q9 24 13 24 L25 23 L29 12 Q30 9 32 8 Z', f: 1 }],
    ['path', { d: 'M32 8 Q34 9 35 12 L39 23 L51 24 Q55 24 52 27 L43 35 L46 48 Q47 52 43 49 L32 42 L21 49 Q17 52 18 48 L21 35 L12 27 Q9 24 13 24 L25 23 L29 12 Q30 9 32 8 Z', c: 1 }],
    ['path', { d: 'M9 12 l2 -3 M55 14 l3 -2 M52 52 l3 3', s: 1 }],
  ],
  moon: [
    ['path', { d: 'M41 9 A24 24 0 1 0 55 41 A19 19 0 1 1 41 9 Z', f: 1 }],
    ['path', { d: 'M41 9 A24 24 0 1 0 55 41 A19 19 0 1 1 41 9 Z', c: 1 }],
    ['path', { d: 'M45 14 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5 Z', s: 1 }],
    ['circle', { cx: 52, cy: 30, r: 1.4, solid: 1 }],
    ['circle', { cx: 42, cy: 52, r: 1.4, solid: 1 }],
  ],
  flower: [
    ['circle', { cx: 32, cy: 25, r: 6, c: 1 }],
    ['circle', { cx: 32, cy: 15, r: 5.5, c: 1 }],
    ['circle', { cx: 41, cy: 20, r: 5.5, c: 1 }],
    ['circle', { cx: 41, cy: 30, r: 5.5, c: 1 }],
    ['circle', { cx: 23, cy: 30, r: 5.5, c: 1 }],
    ['circle', { cx: 23, cy: 20, r: 5.5, c: 1 }],
    ['circle', { cx: 32, cy: 25, r: 3, solid: 1 }],
    ['path', { d: 'M32 36 Q30 46 33 55', c: 1 }],
    ['path', { d: 'M32 46 Q23 41 21 48 Q27 53 32 46 Z', f: 1 }],
    ['path', { d: 'M32 46 Q23 41 21 48 Q27 53 32 46 Z', c: 1 }],
  ],
  book: [
    ['path', { d: 'M9 18 Q21 14 32 20 Q43 14 55 18 L55 47 Q43 43 32 49 Q21 43 9 47 Z', c: 1 }],
    ['path', { d: 'M32 20 L32 49', c: 1 }],
    ['path', { d: 'M15 26 Q22 24 27 27 M36 27 Q42 24 49 26 M15 34 Q22 32 27 35 M36 35 Q42 32 49 34', s: 1 }],
    ['path', { d: 'M43 17 L43 30 L46 27 L49 30 L49 18 Z', f: 1 }],
  ],
  cloud: [
    ['path', { d: 'M16 41 Q7 41 9 32 Q10 23 20 24 Q24 14 35 17 Q46 14 49 25 Q58 26 56 36 Q55 41 47 41 Z', c: 1 }],
    ['path', { d: 'M23 33 Q26 36 29 33 M36 33 Q39 36 42 33', c: 1 }],
    ['circle', { cx: 32.5, cy: 38.5, r: 1.6, solid: 1 }],
    ['path', { d: 'M47 12 l0 0 M52 8 l2 -2', s: 1 }],
  ],
  sun: [
    ['circle', { cx: 32, cy: 32, r: 11, f: 1 }],
    ['circle', { cx: 32, cy: 32, r: 11, c: 1 }],
    ['path', { d: 'M32 10 L32 4 M32 60 L32 54 M10 32 L4 32 M60 32 L54 32 M16 16 L12 12 M48 16 L52 12 M16 48 L12 52 M48 48 L52 52', c: 1 }],
    ['path', { d: 'M27 33 Q29 31 31 33 M34 33 Q36 31 38 33 M28 37 Q32 41 36 37', c: 1 }],
  ],
  leaf: [
    ['path', { d: 'M13 51 Q13 24 43 13 Q51 41 25 51 Q19 53 13 51 Z', f: 1 }],
    ['path', { d: 'M13 51 Q13 24 43 13 Q51 41 25 51 Q19 53 13 51 Z', c: 1 }],
    ['path', { d: 'M17 47 Q27 35 40 18', c: 1 }],
    ['path', { d: 'M22 42 Q21 35 25 31 M28 35 Q34 36 37 32 M31 28 Q30 23 34 20', s: 1 }],
  ],
  tea: [
    ['path', { d: 'M14 28 L19 45 Q20 49 25 49 L39 49 Q44 49 45 45 L50 28 Z', c: 1 }],
    ['path', { d: 'M12 28 L52 28', c: 1 }],
    ['path', { d: 'M50 33 Q59 33 57 40 Q56 45 48 43', c: 1 }],
    ['path', { d: 'M11 54 Q32 58 53 54', c: 1 }],
    ['path', { d: 'M27 22 Q24 17 28 13 M37 22 Q34 17 38 13', s: 1 }],
    ['path', { d: 'M23 28 L21 19 L26 18 L27 27', s: 1 }],
  ],
};

const STYLE = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '2.2',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};

function el(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
  return node;
}

// Build a doodle element for `id` (unknown ids return null). `size` sets the
// CSS width/height; `title` adds an accessible label (never HTML).
export function createDoodleSvg(id, { size = 40, title = '' } = {}) {
  const shapes = SHAPES[id];
  if (!shapes) return null;
  const svg = el('svg', {
    viewBox: '0 0 64 64',
    width: size,
    height: size,
    class: 'doodle doodle-' + id,
    role: 'img',
    'aria-label': title || ('doodle: ' + (DOODLE_LABEL.get(id) || id)),
  });
  svg.style.width = size + 'px';
  svg.style.height = size + 'px';
  const g = el('g', {});
  for (const [tag, a] of shapes) {
    const attrs = { ...STYLE };
    if (tag === 'path') attrs.d = a.d;
    if (tag === 'circle') { attrs.cx = a.cx; attrs.cy = a.cy; attrs.r = a.r; }
    if (a.c) attrs.opacity = '0.95';
    if (a.s) { attrs.opacity = '0.55'; attrs['stroke-width'] = '1.9'; }
    if (a.f || a.solid) {
      attrs.fill = 'currentColor';
      attrs.stroke = a.f ? 'currentColor' : 'none';
      if (a.f) attrs.opacity = '0.82';
      if (a.f) attrs['stroke-width'] = '1.6';
    }
    g.appendChild(el(tag, attrs));
  }
  svg.appendChild(g);
  return svg;
}

export function doodleLabel(id) {
  return DOODLE_LABEL.get(id) || '';
}

// Split a chat message into plain text runs and [doodle:id] tokens.
export function splitDoodleTokens(text) {
  const out = [];
  const src = String(text == null ? '' : text);
  const re = /\[doodle:([a-z]+)\]/gi;
  let last = 0;
  let m;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ type: 'text', text: src.slice(last, m.index) });
    const id = m[1].toLowerCase();
    if (DOODLE_IDS.includes(id)) out.push({ type: 'doodle', id });
    else out.push({ type: 'text', text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ type: 'text', text: src.slice(last) });
  return out.filter((p) => p.type === 'doodle' || p.text);
}

export function hasDoodleToken(text) {
  return splitDoodleTokens(text).some((p) => p.type === 'doodle');
}
