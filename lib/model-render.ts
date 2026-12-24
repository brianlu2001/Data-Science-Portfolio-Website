// Draws a 3D icon on the server with the same light and metal as client/src/metal/shader.ts.
import sharp from 'sharp';
import { REACH, bake, compile, distance, isModel, type IconModel } from '../shared/model.js';

/** Turns, scales and centres the object so it fills the same space as every other icon. Null if there is nothing to see. */
export function fitModel(model: Omit<IconModel, 'fit'>): IconModel | null {
  let fit: IconModel['fit'] = { scale: 1, offset: [0, 0, 0] };
  const n = 56;
  // Measure twice: roughly in a large box, then closely.
  for (let pass = 0, half = 4; pass < 2; pass++) {
    const rows = compile({ ...model, fit: { scale: 1, offset: [0, 0, 0] } }), low = [9, 9, 9], high = [-9, -9, -9], step = (2 * half) / n, centre = fit.offset;
    let filled = 0;
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const at = [x, y, z].map((v, k) => (v + 0.5) * step - half + centre[k]), d = distance(rows, at[0], at[1], at[2]);
      if (d < step * 0.5) { filled++; for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], at[k] + Math.min(d, 0)); high[k] = Math.max(high[k], at[k] - Math.min(d, 0)); } }
    }
    if (high[0] < low[0] || (pass && filled < 40)) return null;
    const size = high.map((v, k) => Math.max(v - low[k], 0.05));
    // Wide and deep objects need room to turn without leaving the frame.
    fit = { scale: Math.min(2.25 / Math.hypot(size[0], size[2]), 1.95 / size[0], 1.75 / size[1]), offset: high.map((v, k) => (v + low[k]) / 2) as [number, number, number] };
    half = Math.max(...size) / 2 * 1.12;
  }
  const done = { ...model, fit };
  return isModel(done) ? done : null;
}

type Vec = [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LIGHT = [0.34, 0.24], TIME = 5.2;
function studio(x: number, y: number, z: number, out: Vec) {
  const h = smooth(-0.8, 0.9, y), w = 0.12 * Math.sin(x * 5 + 1) + 0.06 * Math.sin(x * 11);
  const key = 1.5 * smooth(0.14, 0.25, y + w) * smooth(0.64, 0.42, y + w), low = 0.9 * smooth(-0.52, -0.42, y + w) * smooth(-0.1, -0.3, y + w);
  const lx = LIGHT[0] * 1.4, ly = LIGHT[1] + 0.5, n = Math.hypot(lx, ly, 1), lamp = 2.1 * smooth(0.85, 0.97, (x * lx + y * ly + z) / n), side = 0.7 * smooth(0.3, 1, -x);
  out[0] = mix(0.004, 0.03, h) + 0.75 * key + 0.12 * low + 0.85 * lamp + 0.1 * side;
  out[1] = mix(0.008, 0.075, h) + 0.9 * key + 0.32 * low + 0.94 * lamp + 0.35 * side;
  out[2] = mix(0.018, 0.16, h) + key + 0.72 * low + lamp + 0.9 * side;
}

/** `clay` is a plain grey study that shows the form without reflections. `yaw` and `pitch` walk around the object. */
export function renderModel(model: IconModel, size: number, { clay = false, yaw = 0, pitch = 0, samples = 4 } = {}): Buffer {
  const rows = compile(model), n = 72, field = bake(rows, n), ripple = clay ? 0 : 0.018, pixels = Buffer.alloc(size * size * 4), light: Vec = [0, 0, 0];
  // The gentle liquid ripple of the live metal, frozen at one moment.
  const solid = (x: number, y: number, z: number) => distance(rows, x + ripple * Math.sin(y * 3.4 + TIME * 0.9), y + ripple * Math.sin(z * 2.9 + TIME * 0.7), z + ripple * Math.sin(x * 3.1 + TIME * 0.5));
  const look = (X: number, Y: number, Z: number) => {
    const x = X + ripple * Math.sin(Y * 3.4 + TIME * 0.9), y = Y + ripple * Math.sin(Z * 2.9 + TIME * 0.7), z = Z + ripple * Math.sin(X * 3.1 + TIME * 0.5);
    const cell = (v: number) => Math.min(n - 1.001, Math.max(0, (v / REACH * 0.5 + 0.5) * n - 0.5));
    const u = cell(x), v = cell(y), w = cell(z), i = u | 0, j = v | 0, k = w | 0, a = u - i, b = v - j, c = w - k, at = (k * n + j) * n + i, row = n, slab = n * n;
    const near = mix(mix(field[at], field[at + 1], a), mix(field[at + row], field[at + row + 1], a), b), far = mix(mix(field[at + slab], field[at + slab + 1], a), mix(field[at + slab + row], field[at + slab + row + 1], a), b);
    return mix(near, far, c) + Math.max(0, Math.abs(x) - REACH, Math.abs(y) - REACH, Math.abs(z) - REACH);
  };
  const ay = clay ? yaw : LIGHT[0] * 0.4 + 0.1 * Math.sin(TIME * 0.4) + yaw, ax = clay ? pitch : -LIGHT[1] * 0.26 + pitch, cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
  // The same order as the shader: v.yz *= rot(ax), then v.xz *= rot(ay).
  const into = (x: number, y: number, z: number): Vec => { const Y = y * cx + z * sx, Z = -y * sx + z * cx; return [x * cy + Z * sy, Y, -x * sy + Z * cy]; };
  const back = (x: number, y: number, z: number): Vec => { const X = x * cy - z * sy, Z = x * sy + z * cy; return [X, y * cx - Z * sx, y * sx + Z * cx]; };
  const zoom = 1.24, eye = into(0, 0, 4.2), px = 2.6 * zoom / size, sum = new Float32Array(4);
  const ray = (u: number, v: number) => {
    const length = Math.hypot(u, v, 4.2), [dx, dy, dz] = into(u / length, v / length, -4.2 / length);
    const b = eye[0] * dx + eye[1] * dy + eye[2] * dz, h = b * b - 4.2 * 4.2 + 2.5;
    if (h <= 0) return;
    let t = -b - Math.sqrt(h), hit = false;
    const far = -b + Math.sqrt(h);
    for (let i = 0; i < 110 && t < far; i++) { const d = look(eye[0] + dx * t, eye[1] + dy * t, eye[2] + dz * t); if (d < 0.004) { hit = true; break; } t += Math.max(d * 0.85, 0.003); }
    if (!hit) return;
    let d = 0;
    for (let i = 0; i < 6; i++) { d = solid(eye[0] + dx * t, eye[1] + dy * t, eye[2] + dz * t); t += Math.max(-0.02, Math.min(0.03, d * 0.9)); }
    if (d > px * 1.5) return;
    const x = eye[0] + dx * t, y = eye[1] + dy * t, z = eye[2] + dz * t, e = 0.0095;
    const p = solid(x + e, y - e, z - e), q = solid(x - e, y - e, z + e), r = solid(x - e, y + e, z - e), s = solid(x + e, y + e, z + e);
    let nx = p - q - r + s, ny = -p - q + r + s, nz = -p + q - r + s;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    if (!clay) {
      nx += 0.17 * Math.sin(y * 3.7 + z * 2.3 + TIME * 0.6); ny += 0.17 * Math.sin(x * 3.1 + y * 2.2 - TIME * 0.5); nz += 0.17 * Math.sin(x * 2.7 - y * 3.3 + TIME * 0.4);
      const length = Math.hypot(nx, ny, nz); nx /= length; ny /= length; nz /= length;
    }
    const ao = Math.min(1, Math.max(0, solid(x + nx * 0.16, y + ny * 0.16, z + nz * 0.16) / 0.16)), facing = -(nx * dx + ny * dy + nz * dz);
    if (clay) {
      const [vx, vy, vz] = back(nx, ny, nz), shade = (0.16 + 0.84 * Math.max(0, vx * -0.42 + vy * 0.66 + vz * 0.62)) * (0.45 + 0.55 * ao);
      for (let k = 0; k < 3; k++) sum[k] += Math.min(1, shade * [0.9, 0.93, 1][k]);
    } else {
      const [rx, ry, rz] = back(dx + 2 * facing * nx, dy + 2 * facing * ny, dz + 2 * facing * nz), f = (1 - Math.max(facing, 0)) ** 4;
      studio(rx, ry, rz, light);
      for (let k = 0; k < 3; k++) {
        const c = light[k] * mix([0.72, 0.82, 0.94][k], 1, f) * (0.32 + 0.68 * ao) + [0.12, 0.36, 0.85][k] * f * 0.6;
        sum[k] += (1 - Math.exp(-c * 1.35)) ** 0.86;
      }
    }
    sum[3]++;
  };
  const spots = [[0.25, 0.375], [0.75, 0.625], [0.375, 0.875], [0.875, 0.125]].slice(0, samples);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    sum.fill(0);
    for (const [a, b] of spots) ray(((x + a) / size * 2 - 1) * zoom, (1 - (y + b) / size * 2) * zoom);
    const at = (y * size + x) * 4;
    if (sum[3]) { for (let k = 0; k < 3; k++) pixels[at + k] = sum[k] / sum[3] * 255; pixels[at + 3] = sum[3] / samples * 255; }
  }
  return pixels;
}
const picture = (pixels: Buffer, size: number) => sharp(pixels, { raw: { width: size, height: size, channels: 4 } });
export const posterOf = (model: IconModel) => picture(renderModel(model, 560), 560).webp({ quality: 82 }).toBuffer();
export const metalView = (model: IconModel, size = 448) => picture(renderModel(model, size), size).flatten({ background: '#03060d' }).png().toBuffer();
/** The final metal view and three plain ones: front, from the side and from above. */
export async function reviewSheet(model: IconModel): Promise<Buffer> {
  const size = 400, views = [renderModel(model, size, { samples: 2 }), ...[{}, { yaw: 1.2, pitch: 0.12 }, { yaw: -0.5, pitch: 0.75 }].map(view => renderModel(model, size, { clay: true, samples: 1, ...view }))];
  const tiles = await Promise.all(views.map((view, i) => picture(view, size).flatten({ background: i ? '#1c222b' : '#03060d' }).png().toBuffer()));
  return sharp({ create: { width: size * 2 + 6, height: size * 2 + 6, channels: 3, background: '#5a6472' } })
    .composite(tiles.map((input: Buffer, i: number) => ({ input, left: (i % 2) * (size + 6), top: (i >> 1) * (size + 6) }))).png().toBuffer();
}
