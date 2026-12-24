/**
 * A real 3D object described as data: a short list of simple solids that are joined or cut away.
 * The server checks it, renders it for review and for the still picture; the browser draws it live.
 * Everything uses the same distance function below, and metal/shader.ts repeats it for the GPU.
 */
export const SOLIDS = ['box', 'ball', 'cylinder', 'cone', 'ring', 'rod', 'wedge'] as const;
export const MIRRORS = ['none', 'x', 'z', 'xz'] as const;
export const MAX_PARTS = 24;
type Vec = [number, number, number];
export interface ModelPart {
  shape: (typeof SOLIDS)[number];
  at: Vec; to: Vec; turn: Vec; size: Vec;
  round: number; soft: number; cut: boolean; mirror: (typeof MIRRORS)[number];
}
export interface IconModel {
  parts: ModelPart[];
  /** How the object is turned towards the viewer, in degrees. */
  view: { yaw: number; pitch: number };
  /** Set by the server so that every object fills the same space. */
  fit: { scale: number; offset: Vec };
}

const finite = (value: unknown, limit: number) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
const triple = (value: unknown, limit: number) => Array.isArray(value) && value.length === 3 && value.every(item => finite(item, limit));
/** Nothing is drawn unless every field is a plain number or a known word within its limits. */
export function isModel(value: unknown): value is IconModel {
  const model = value as IconModel;
  return !!model && Array.isArray(model.parts) && model.parts.length > 0 && model.parts.length <= MAX_PARTS
    && !!model.view && finite(model.view.yaw, 90) && finite(model.view.pitch, 60)
    && !!model.fit && finite(model.fit.scale, 50) && model.fit.scale > 0 && triple(model.fit.offset, 50)
    && model.parts.every(part => !!part && SOLIDS.includes(part.shape) && MIRRORS.includes(part.mirror) && typeof part.cut === 'boolean'
      && triple(part.at, 4) && triple(part.to, 4) && triple(part.turn, 720) && triple(part.size, 360) && finite(part.round, 1) && finite(part.soft, 1));
}

// ---------- Compiled form ----------
export const TEXELS = 5; // RGBA values per row: one row for the whole object, then one per part
type Matrix = number[]; // rows, turning a world direction into the part's own axes
const multiply = (a: Matrix, b: Matrix) => { const m: number[] = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]); return m; };
const transpose = (m: Matrix) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function rotation([x, y, z]: Vec): Matrix {
  const [a, b, c] = [x, y, z].map(angle => angle * Math.PI / 180), s = Math.sin, k = Math.cos;
  return multiply([k(c), -s(c), 0, s(c), k(c), 0, 0, 0, 1], multiply([k(b), 0, s(b), 0, 1, 0, -s(b), 0, k(b)], [1, 0, 0, 0, k(a), -s(a), 0, s(a), k(a)]));
}
/** Rows of numbers the GPU reads as a texture and `distance` reads as they are. */
export function compile(model: IconModel): Float32Array {
  const rows = new Float32Array((model.parts.length + 1) * TEXELS * 4);
  const view = transpose(multiply(rotation([model.view.pitch, 0, 0]), rotation([0, model.view.yaw, 0])));
  for (let r = 0; r < 3; r++) rows.set([view[r * 3], view[r * 3 + 1], view[r * 3 + 2], model.fit.offset[r]], r * 4);
  rows[12] = model.fit.scale;
  model.parts.forEach((part, i) => {
    let { at, size } = part, turn = transpose(rotation(part.turn));
    if (part.shape === 'rod') {
      const along = part.to.map((v, k) => v - at[k]), length = Math.hypot(...along) || 1e-4, up = along.map(v => v / length);
      const side = Math.abs(up[1]) < 0.9 ? [up[2], 0, -up[0]] : [0, -up[2], up[1]], n = Math.hypot(...side), x = side.map(v => v / n);
      const z = [x[1] * up[2] - x[2] * up[1], x[2] * up[0] - x[0] * up[2], x[0] * up[1] - x[1] * up[0]];
      turn = [...x, ...up, ...z];
      size = [part.size[0], length / 2, part.size[1]];
      at = at.map((v, k) => (v + part.to[k]) / 2) as Vec;
    }
    const reach = part.shape === 'ball' ? Math.max(...size) : part.shape === 'ring' ? size[0] + size[1]
      : part.shape === 'rod' ? size[1] + Math.max(size[0], size[2]) : part.shape === 'cone' ? Math.hypot(Math.max(size[0], size[2]), size[1]) : Math.hypot(...size);
    const kind = SOLIDS.indexOf(part.shape) + (part.cut ? 8 : 0) + MIRRORS.indexOf(part.mirror) * 16;
    rows.set([...at, reach, turn[0], turn[1], turn[2], kind, turn[3], turn[4], turn[5], part.round, turn[6], turn[7], turn[8], part.soft, ...size, 0], (i + 1) * TEXELS * 4);
  });
  return rows;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
function solid(kind: number, x: number, y: number, z: number, a: number, b: number, c: number, r: number) {
  if (kind === 0) { const u = Math.abs(x) - a + r, v = Math.abs(y) - b + r, w = Math.abs(z) - c + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0) - r; }
  if (kind === 1) { const k = Math.hypot(x / a, y / b, z / c), g = Math.hypot(x / (a * a), y / (b * b), z / (c * c)); return k < 1e-4 ? -Math.min(a, b, c) : k * (k - 1) / g; }
  if (kind === 2) { const m = Math.min(a, c), u = (Math.hypot(x / a, z / c) - 1) * m + r, v = Math.abs(y) - b + r; return Math.min(Math.max(u, v), 0) + Math.hypot(Math.max(u, 0), Math.max(v, 0)) - r; }
  if (kind === 3) {
    const r1 = Math.max(a - r, 0.001), r2 = Math.max(c - r, 0.001), h = b - r, q = Math.hypot(x, z);
    const ax = q - Math.min(q, y < 0 ? r1 : r2), ay = Math.abs(y) - h, kx = r2 - r1, ky = 2 * h;
    const t = clamp(((r2 - q) * kx + (h - y) * ky) / (kx * kx + ky * ky), 0, 1), bx = q - r2 + kx * t, by = y - h + ky * t;
    return (bx < 0 && ay < 0 ? -1 : 1) * Math.sqrt(Math.min(ax * ax + ay * ay, bx * bx + by * by)) - r;
  }
  if (kind === 4) {
    const half = clamp(c, 1, 360) * Math.PI / 360, s = Math.sin(half), k = Math.cos(half), u = Math.abs(x);
    const l = k * u > s * y ? u * s + y * k : Math.hypot(u, y);
    return Math.sqrt(Math.max(u * u + y * y + z * z + a * a - 2 * a * l, 0)) - b;
  }
  if (kind === 5) { const t = clamp(y, -b, b); return Math.hypot(x, y - t, z) - (a + (c - a) * (t / b * 0.5 + 0.5)); }
  // Wedge: an upright triangle with its point at the top, given depth.
  const A = a - r, B = b - r, C = c - r, u = Math.abs(x), n = Math.hypot(2 * B, A);
  const slope = (u * 2 * B + (y - B) * A) / n, base = -B - y, flat = Math.max(slope, base), deep = Math.abs(z) - C;
  let edge = flat;
  if (flat > 0) {
    const t = clamp(((u - A) * -A + (y + B) * 2 * B) / (n * n), 0, 1), dx = u - A + A * t, dy = y + B - 2 * B * t, ex = Math.max(u - A, 0);
    edge = Math.sqrt(Math.min(dx * dx + dy * dy, ex * ex + (y + B) * (y + B)));
  }
  return Math.min(Math.max(edge, deep), 0) + Math.hypot(Math.max(edge, 0), Math.max(deep, 0)) - r;
}

/** Signed distance to the object at a point in the space the icon is shown in. */
export function distance(rows: Float32Array, wx: number, wy: number, wz: number) {
  const s = rows[12], ox = wx / s + rows[3], oy = wy / s + rows[7], oz = wz / s + rows[11];
  const px = rows[0] * ox + rows[1] * oy + rows[2] * oz, py = rows[4] * ox + rows[5] * oy + rows[6] * oz, pz = rows[8] * ox + rows[9] * oy + rows[10] * oz;
  let d = 9;
  for (let i = TEXELS * 4; i < rows.length; i += TEXELS * 4) {
    const code = rows[i + 7], mirror = code >> 4, cut = (code & 8) > 0, k = rows[i + 15];
    const x = (mirror & 1 ? Math.abs(px) : px) - rows[i], y = py - rows[i + 1], z = (mirror & 2 ? Math.abs(pz) : pz) - rows[i + 2];
    const near = Math.sqrt(x * x + y * y + z * z) - rows[i + 3];
    if (near > (cut ? -d : d) + k) continue;
    let e = solid(code & 7, rows[i + 4] * x + rows[i + 5] * y + rows[i + 6] * z, rows[i + 8] * x + rows[i + 9] * y + rows[i + 10] * z, rows[i + 12] * x + rows[i + 13] * y + rows[i + 14] * z,
      rows[i + 16], rows[i + 17], rows[i + 18], rows[i + 11]);
    if (cut) { e = -e; const h = k > 0 ? Math.max(k - Math.abs(d - e), 0) / k : 0; d = Math.max(d, e) + h * h * k * 0.25; }
    else { const h = k > 0 ? Math.max(k - Math.abs(d - e), 0) / k : 0; d = Math.min(d, e) - h * h * k * 0.25; }
  }
  return d * s;
}

export const REACH = 1.3; // half the width of the cube the field covers
/** The distance function sampled on a grid, so that finding the surface costs one lookup per step however many parts there are. */
export function bake(rows: Float32Array, n: number) {
  const field = new Float32Array(n * n * n), step = (2 * REACH) / n;
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) field[i++] = distance(rows, (x + 0.5) * step - REACH, (y + 0.5) * step - REACH, (z + 0.5) * step - REACH);
  return field;
}

/** For every cell of a coarse grid, the parts that can shape the surface there (bit i = part i). Most places need only two or three. */
export function reach(rows: Float32Array, n: number) {
  const masks = new Uint32Array(n * n * n), step = (2 * REACH) / n, s = rows[12], size = TEXELS * 4;
  const slack = step / s * Math.sqrt(3) * 1.25; // the cell's own size, with room for solids whose distance is an estimate
  for (let z = 0, cell = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, cell++) {
    const wx = (x + 0.5) * step - REACH, wy = (y + 0.5) * step - REACH, wz = (z + 0.5) * step - REACH, d = distance(rows, wx, wy, wz) / s;
    const ox = wx / s + rows[3], oy = wy / s + rows[7], oz = wz / s + rows[11];
    const px = rows[0] * ox + rows[1] * oy + rows[2] * oz, py = rows[4] * ox + rows[5] * oy + rows[6] * oz, pz = rows[8] * ox + rows[9] * oy + rows[10] * oz;
    let mask = 0;
    for (let i = size, part = 1; i < rows.length; i += size, part++) {
      const code = rows[i + 7], mirror = code >> 4, u = (mirror & 1 ? Math.abs(px) : px) - rows[i], v = py - rows[i + 1], w = (mirror & 2 ? Math.abs(pz) : pz) - rows[i + 2], cut = (code & 8) > 0;
      const e = solid(code & 7, rows[i + 4] * u + rows[i + 5] * v + rows[i + 6] * w, rows[i + 8] * u + rows[i + 9] * v + rows[i + 10] * w, rows[i + 12] * u + rows[i + 13] * v + rows[i + 14] * w, rows[i + 16], rows[i + 17], rows[i + 18], rows[i + 11]);
      if (e <= (cut ? -d : Math.max(d, 0)) + slack + 0.4 * (rows[i + 15] > 0 ? 1 : 0) * Math.min(1, rows[i + 15] / 0.4)) mask |= 1 << part;
    }
    masks[cell] = mask >>> 0;
  }
  return masks;
}
