// Finds flat marks (logos) in a picture and returns them as SVG outlines.
import sharp from 'sharp';

const SIZE = 640; // working resolution; outlines come back in a SIZE x SIZE view box
export interface Mark { path: string; coverage: number }

function components(on: Uint8Array, n: number) {
  const label = new Int32Array(n * n), found: { id: number; area: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < on.length; start++) {
    if (!on[start] || label[start]) continue;
    const part = { id: found.length + 1, area: 0, x0: n, y0: n, x1: 0, y1: 0 };
    label[start] = part.id; stack.push(start);
    while (stack.length) {
      const at = stack.pop()!, x = at % n, y = (at - x) / n;
      part.area++;
      part.x0 = Math.min(part.x0, x); part.x1 = Math.max(part.x1, x); part.y0 = Math.min(part.y0, y); part.y1 = Math.max(part.y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = x + dx, v = y + dy, to = v * n + u;
        if (u >= 0 && v >= 0 && u < n && v < n && on[to] && !label[to]) { label[to] = part.id; stack.push(to); }
      }
    }
    found.push(part);
  }
  return { label, found };
}

/** Drops points that lie within `tolerance` of the line between their neighbours. */
function simplify(points: number[][], tolerance: number): number[][] {
  if (points.length < 4) return points;
  const keep = new Uint8Array(points.length), stack = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop()!, [ax, ay] = points[a], [bx, by] = points[b], length = Math.hypot(bx - ax, by - ay);
    let worst = 0, index = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const away = length < 1e-6 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
      if (away > worst) { worst = away; index = i; }
    }
    if (worst > tolerance) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Marching squares with interpolation, so edges keep the smoothness of the source's antialiasing. */
export function outline(field: Float32Array, n: number): string {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? -1 : field[y * n + x]);
  const next = new Map<string, number[]>();
  const id = (p: number[]) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const starts: number[][] = [];
  for (let y = -1; y < n; y++) for (let x = -1; x < n; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1);
    const kind = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
    if (!kind || kind === 15) continue;
    const top = () => [x + a / (a - b), y], right = () => [x + 1, y + b / (b - c)], bottom = () => [x + d / (d - c), y + 1], left = () => [x, y + a / (a - d)];
    const add = (from: number[], to: number[]) => { next.set(id(from), to); starts.push(from); };
    // Inside is kept on the same side of every segment, so segments chain head to tail.
    switch (kind) {
      case 1: add(bottom(), left()); break; case 14: add(left(), bottom()); break;
      case 2: add(right(), bottom()); break; case 13: add(bottom(), right()); break;
      case 3: add(right(), left()); break; case 12: add(left(), right()); break;
      case 4: add(top(), right()); break; case 11: add(right(), top()); break;
      case 6: add(top(), bottom()); break; case 9: add(bottom(), top()); break;
      case 7: add(top(), left()); break; case 8: add(left(), top()); break;
      case 5: add(top(), left()); add(bottom(), right()); break;
      case 10: add(left(), bottom()); add(right(), top()); break;
    }
  }
  let path = '';
  for (const start of starts) {
    const ring: number[][] = [];
    for (let point: number[] | undefined = start; point;) {
      const key = id(point), to: number[] | undefined = next.get(key);
      if (!to) break;
      next.delete(key); ring.push(point); point = to;
    }
    if (ring.length < 8) continue;
    // Split the closed ring in two so simplification has fixed ends to work between.
    const half = ring.length >> 1, points = [...simplify(ring.slice(0, half + 1), 0.22).slice(0, -1), ...simplify([...ring.slice(half), ring[0]], 0.22).slice(0, -1)];
    if (points.length > 2) path += 'M' + points.map(([x, y]) => `${(x + 0.5).toFixed(1)} ${(y + 0.5).toFixed(1)}`).join('L') + 'Z';
  }
  return path;
}

export const LONGEST_PATH = 60000;
export const safePath = (path: string) => path.length > 0 && path.length <= LONGEST_PATH && /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(path);
export const toSvg = (path: string, size = SIZE) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><path fill="#fff" fill-rule="evenodd" d="${path}"/></svg>`;

/**
 * Candidate marks, most logo-like first. `flat` is false for photographs, where the
 * candidates are only worth using if someone (or a vision model) confirms one.
 */
export async function findMarks(picture: Buffer): Promise<{ marks: Mark[]; flat: boolean }> {
  const n = SIZE;
  const { data } = await sharp(picture, { limitInputPixels: 25_000_000 }).ensureAlpha()
    .resize(n, n, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer({ resolveWithObject: true });
  // Where the picture itself is (the letterbox around it is not part of it).
  const { width = 1, height = 1 } = await sharp(picture).metadata();
  const w = Math.min(n, Math.round(n * width / Math.max(width, height))), h = Math.min(n, Math.round(n * height / Math.max(width, height)));
  const x0 = (n - w) >> 1, y0 = (n - h) >> 1, inset = 3, inside = (x: number, y: number) => x >= x0 + inset && x < x0 + w - inset && y >= y0 + inset && y < y0 + h - inset;

  let clear = 0, total = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { total++; if (data[(y * n + x) * 4 + 3] < 40) clear++; }
  const transparent = clear / total > 0.12;
  const colour = (i: number) => {
    const a = transparent ? data[i * 4 + 3] / 255 : 1;
    return [0, 1, 2].map(k => data[i * 4 + k] * a + 255 * (1 - a) * 0);
  };
  // Background: the most common colour around the border.
  const bins = new Map<string, { count: number; sum: number[] }>(), border: number[] = [];
  for (let y = y0 + inset; y < y0 + h - inset; y++) for (let x = x0 + inset; x < x0 + w - inset; x++) {
    if (Math.min(x - x0, x0 + w - 1 - x, y - y0, y0 + h - 1 - y) > 8) continue;
    const i = y * n + x, c = colour(i), key = c.map(v => v >> 4).join();
    const bin = bins.get(key) ?? { count: 0, sum: [0, 0, 0] };
    bin.count++; c.forEach((v, k) => { bin.sum[k] += v; }); bins.set(key, bin); border.push(i);
  }
  const top = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  if (!top) return { marks: [], flat: false };
  const ground = top.sum.map(v => v / top.count);
  const away = (i: number, from: number[]) => { const c = colour(i); return Math.hypot(c[0] - from[0], c[1] - from[1], c[2] - from[2]); };
  const even = border.filter(i => away(i, ground) < 40).length / border.length;

  // The few colours the picture is painted with.
  const palette: { c: number[]; count: number }[] = [];
  let painted = 0;
  for (let y = y0 + inset; y < y0 + h - inset; y += 2) for (let x = x0 + inset; x < x0 + w - inset; x += 2) {
    const i = y * n + x, c = colour(i);
    if ((transparent && data[i * 4 + 3] < 128) || (!transparent && away(i, ground) < 46)) continue;
    painted++;
    const near = palette.find(p => Math.hypot(p.c[0] - c[0], p.c[1] - c[1], p.c[2] - c[2]) < 64);
    if (near) { near.count++; near.c = near.c.map((v, k) => v + (c[k] - v) / near.count); } else palette.push({ c, count: 1 });
  }
  palette.sort((a, b) => b.count - a.count);
  const covered = palette.slice(0, 4).reduce((sum, p) => sum + p.count, 0) / Math.max(1, painted);
  const plain = (transparent || even > 0.6) && painted > 40;

  const fields: Float32Array[] = [];
  const paint = (value: (i: number) => number) => {
    const field = new Float32Array(n * n).fill(-1);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inside(x, y)) field[y * n + x] = Math.max(-1, Math.min(1, value(y * n + x)));
    fields.push(field);
  };
  const alone = (p: { c: number[] }) => {
    // One colour against everything else: keeps cut-outs such as the B in a filled badge.
    paint(i => (transparent && data[i * 4 + 3] < 128 ? -1 : Math.min((away(i, ground) - 46) / 40, (72 - away(i, p.c)) / 40)));
  };
  if (transparent) paint(i => (data[i * 4 + 3] - 127.5) / 127.5); else paint(i => (away(i, ground) - 46) / 40);
  palette.slice(0, 4).filter(p => p.count > painted * 0.12).forEach(alone);

  const marks: (Mark & { on: Uint8Array; score: number })[] = [];
  fields.forEach((field, order) => {
    const on = new Uint8Array(n * n);
    for (let i = 0; i < on.length; i++) on[i] = field[i] > 0 ? 1 : 0;
    const { label, found } = components(on, n);
    const biggest = Math.max(0, ...found.map(part => part.area));
    // Specks go, and so do bands that run along the edge of the picture.
    const parts = found.filter(part => part.area > Math.max(24, biggest * 0.004) &&
      !(part.x1 - part.x0 > w * 0.9 && (part.y0 <= y0 + inset || part.y1 >= y0 + h - inset - 1)) &&
      !(part.y1 - part.y0 > h * 0.9 && (part.x0 <= x0 + inset || part.x1 >= x0 + w - inset - 1)));
    if (!parts.length || parts.length > 60) return;
    // Parts that sit close together form one mark; a wordmark beside a symbol becomes a second one.
    const group = parts.map((_, i) => i), root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
    const reach = 0.06 * Math.max(Math.max(...parts.map(p => p.x1)) - Math.min(...parts.map(p => p.x0)), Math.max(...parts.map(p => p.y1)) - Math.min(...parts.map(p => p.y0)));
    parts.forEach((a, i) => parts.forEach((b, j) => {
      if (j <= i) return;
      const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
      if (Math.hypot(dx, dy) < reach) group[root(i)] = root(j);
    }));
    const groups = new Map<number, typeof parts>();
    parts.forEach((part, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), part]));
    const sets = [...groups.values()];
    if (sets.length > 1) sets.push(parts);
    for (const set of sets) {
      const area = set.reduce((sum, part) => sum + part.area, 0);
      if (area < biggest * 0.2 || area < n * n * 0.0012) continue;
      const ids = new Set(set.map(part => part.id)), own = new Float32Array(n * n), mask = new Uint8Array(n * n);
      // Keep soft edge pixels that touch the kept parts, so outlines stay smooth.
      for (let i = 0; i < own.length; i++) {
        const keep = field[i] > 0 ? ids.has(label[i]) : true;
        own[i] = keep ? field[i] : -1; mask[i] = field[i] > 0 && keep ? 1 : 0;
      }
      if (marks.some(mark => { let both = 0, either = 0; for (let i = 0; i < mask.length; i++) { both += mask[i] & mark.on[i]; either += mask[i] | mark.on[i]; } return both / either > 0.94; })) continue;
      const bw = Math.max(...set.map(p => p.x1)) - Math.min(...set.map(p => p.x0)) + 1, bh = Math.max(...set.map(p => p.y1)) - Math.min(...set.map(p => p.y0)) + 1;
      const compact = Math.min(bw, bh) / Math.max(bw, bh), solid = area / (bw * bh);
      const path = outline(own, n);
      if (!safePath(path)) continue;
      // Compact marks made of few parts read best as one object; a solid block hides whatever is on it.
      marks.push({ path, on: mask, coverage: area / (n * n), score: compact * 1.4 + Math.min(1, area / biggest) * 0.5 - Math.min(1, set.length / 14) - (solid > 0.9 ? 0.9 : 0) - (order ? 0.6 : 0) });
    }
  });
  marks.sort((a, b) => b.score - a.score);
  // One or two clean shapes on a plain ground are a logo even when they are shaded with a gradient.
  const flat = plain && marks.length > 0 && ((covered > 0.86 && palette.length < 24) || marks.length <= 2);
  return { marks: marks.slice(0, 6).map(({ path, coverage }) => ({ path, coverage })), flat };
}
