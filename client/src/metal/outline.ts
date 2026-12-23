// Turns a flat SVG mark into a signed distance field the shader can inflate into metal.
export const FIELD = 440;
const SPAN = 2.5; // world units covered by the texture; the mark fits inside -1..1

function distance1d(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, n: number) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = 0;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (z[i + 1] < q) i++;
    d[q] = f[v[i]] + (q - v[i]) ** 2;
  }
}

function distance2d(grid: Float64Array, n: number) {
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) f[y] = grid[y * n + x];
    distance1d(f, d, v, z, n);
    for (let y = 0; y < n; y++) grid[y * n + x] = d[y];
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) f[x] = grid[y * n + x];
    distance1d(f, d, v, z, n);
    for (let x = 0; x < n; x++) grid[y * n + x] = d[x];
  }
}

function blur(src: Float32Array, n: number, radius: number, passes: number) {
  let a = src.slice(), b = new Float32Array(src.length);
  for (let pass = 0; pass < passes * 2; pass++) {
    const step = pass % 2 ? n : 1, line = pass % 2 ? 1 : n;
    for (let j = 0; j < n; j++) {
      let sum = 0;
      const at = (i: number) => a[j * line + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        b[j * line + i * step] = sum / (radius * 2 + 1);
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

export async function loadOutline(name: string): Promise<Float32Array> {
  const response = await fetch(`/metal/${name}.svg`);
  if (!response.ok) throw new Error(`No outline for ${name}`);
  const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
  const [vx, vy, vw, vh] = (svg.documentElement.getAttribute('viewBox') ?? '0 0 24 24').split(/[\s,]+/).map(Number);
  const shape = new Path2D(Array.from(svg.querySelectorAll('path')).map(path => path.getAttribute('d') ?? '').join(' '));
  const n = FIELD, canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const draw = (scale: number, x: number, y: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, n, n);
    ctx.setTransform(scale, 0, 0, scale, x, y); ctx.fill(shape, 'evenodd');
    return ctx.getImageData(0, 0, n, n).data;
  };
  // Find the drawn bounds, then redraw so every mark has the same visual size.
  const first = n / Math.max(vw, vh);
  let pixels = draw(first, -vx * first, -vy * first);
  let x0 = n, x1 = 0, y0 = n, y1 = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (pixels[(y * n + x) * 4 + 3] > 127) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = (x1 - x0 + 1) / first, h = (y1 - y0 + 1) / first;
  const scale = Math.min(n * 2.1 / SPAN / w, n * 1.8 / SPAN / h);
  pixels = draw(scale, n / 2 - (vx + x0 / first + w / 2) * scale, n / 2 - (vy + y0 / first + h / 2) * scale);

  const outside = new Float64Array(n * n), inside = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const a = pixels[i * 4 + 3] / 255;
    outside[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
    inside[i] = a >= 1 ? 1e20 : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  distance2d(outside, n); distance2d(inside, n);
  const field = new Float32Array(n * n), unit = SPAN / n;
  for (let i = 0; i < field.length; i++) field[i] = (Math.sqrt(outside[i]) - Math.sqrt(inside[i])) * unit;
  // Red: the crisp edge. Green: a soft copy that gives the surface its swell.
  const edge = blur(field, n, 2, 2), swell = blur(field, n, 7, 3), out = new Float32Array(n * n * 2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const from = (n - 1 - y) * n + x, to = (y * n + x) * 2;
    out[to] = edge[from]; out[to + 1] = swell[from];
  }
  return out;
}
