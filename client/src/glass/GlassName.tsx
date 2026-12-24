import { useEffect, useRef, useState } from 'react';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';
import { FrameBudget, buildProgram, getQuality, pointer, switchToStills, useQuality } from '@/lib/device';
import { VERTEX } from '@/metal/shader';
import { NAME } from './shaders';

/** Draws the letters twice: blurred for the bevel, crisp for the edge. Blurs by scaling, since Safari has no canvas filter. */
function letters(width: number, height: number) {
  // A fixed pixel budget: tall phone screens would otherwise cost several times more than a laptop.
  const budget = getQuality() === 'high' ? 1.1e6 : 4.5e5;
  const w = Math.min(1400, Math.round(Math.sqrt((budget * width) / height))), h = Math.max(120, Math.round((w * height) / width));
  const make = (cw: number, ch: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    return canvas.getContext('2d', { willReadFrequently: true })!;
  };
  const stacked = width / height < 1.05;
  const lines = stacked ? ['Brian', 'Lu'] : ['Brian Lu'];
  const sharp = make(w, h);
  sharp.fillStyle = '#000'; sharp.fillRect(0, 0, w, h);
  sharp.fillStyle = '#fff'; sharp.textAlign = 'center'; sharp.textBaseline = 'middle';
  sharp.font = "600 100px 'Unbounded Name', sans-serif";
  const widest = Math.max(...lines.map(line => sharp.measureText(line).width));
  const size = Math.min((100 * w * (stacked ? 0.84 : 0.88)) / widest, (h * 0.62) / lines.length);
  sharp.font = `600 ${size}px 'Unbounded Name', sans-serif`;
  lines.forEach((line, i) => sharp.fillText(line, w / 2, h * 0.44 + (i - (lines.length - 1) / 2) * size * 1.08));

  const pixels = sharp.getImageData(0, 0, w, h).data;
  const soft = (radius: number) => {
    // Three box passes on one channel are close to a Gaussian.
    let a = new Float32Array(w * h), b = new Float32Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = pixels[i * 4];
    const r = Math.max(1, Math.round(radius)), span = r * 2 + 1;
    for (let pass = 0; pass < 6; pass++) {
      const across = pass % 2 === 0, lineCount = across ? h : w, length = across ? w : h, step = across ? 1 : w, skip = across ? w : 1;
      for (let j = 0; j < lineCount; j++) {
        const start = j * skip;
        let sum = 0;
        for (let i = 0; i <= r; i++) sum += a[start + Math.min(length - 1, i) * step];
        for (let i = 0; i < length; i++) {
          b[start + i * step] = sum / span;
          if (i + r + 1 < length) sum += a[start + (i + r + 1) * step];
          if (i - r >= 0) sum -= a[start + (i - r) * step];
        }
      }
      [a, b] = [b, a];
    }
    return a;
  };
  const near = soft(size * 0.038), far = soft(size * 0.09), edge = soft(1), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const from = y * w + x, to = ((h - 1 - y) * w + x) * 4;
    out[to] = near[from] * 0.6 + far[from] * 0.4;
    // A slightly soft edge is what lets the shader place it between texture pixels, so it never shows steps.
    out[to + 1] = edge[from];
  }
  return { data: out, w, h };
}

export default function GlassName({ onReady }: { onReady: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const quality = useQuality();
  const { reducedMotion } = usePortfolioMotion();
  const done = useRef(onReady);
  done.current = onReady;
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (quality === 'still' || !canvas) { done.current(); return; }
    let request = 0, alive = true, visible = true, last = 0, time = 4, intro = reducedMotion ? 1 : 0;
    let lx = 0.25, ly = 0.2, speed = 0;
    let render: ((now: number) => void) | undefined;
    const budget = new FrameBudget(0.45);
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) { switchToStills(false); return; }
    const wake = () => { if (!request && render && visible && !document.hidden) { last = 0; request = requestAnimationFrame(render); } };
    const lost = (event: Event) => { event.preventDefault(); if (alive) switchToStills(false); };
    canvas.addEventListener('webglcontextlost', lost);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', wake);
    let resizer: ResizeObserver | undefined, timer = 0;

    void (async () => {
      const [u] = await Promise.all([
        buildProgram(gl, VERTEX, NAME),
        document.fonts.load("600 100px 'Unbounded Name'", 'Brian Lu').catch(() => []),
      ]);
      if (!alive) return;
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      const resize = () => {
        const width = canvas.clientWidth, height = canvas.clientHeight;
        if (!width || !height) return;
        const cap = getQuality() === 'high' ? 3e6 : 9e5;
        const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(cap / (width * height))) * budget.scale;
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      };
      const cut = () => {
        if (!canvas.clientWidth || !canvas.clientHeight) return;
        const name = letters(canvas.clientWidth, canvas.clientHeight);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, name.w, name.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, name.data);
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
        resize();
      };
      cut();
      render = now => {
        request = 0;
        if (!alive || !visible || document.hidden) return;
        const elapsed = last ? now - last : 16, seconds = Math.min(elapsed, 50) / 1000;
        last = now;
        if (!reducedMotion) {
          request = requestAnimationFrame(render!);
          const verdict = budget.tick(elapsed);
          if (verdict === 'resize') resize();
          if (verdict === 'give-up') { switchToStills(); return; }
          time += seconds;
          intro = Math.min(1, intro + seconds / 2.2);
          const idle = now - pointer.last > 5000;
          const aimX = idle ? 0.15 + 0.45 * Math.sin(now / 2000) : (pointer.x / window.innerWidth) * 2 - 1;
          const aimY = idle ? 0.12 + 0.3 * Math.cos(now / 2700) : 1 - (pointer.y / window.innerHeight) * 2;
          const step = 1 - Math.exp(-seconds * 6), dx = (aimX - lx) * step, dy = (aimY - ly) * step;
          lx += dx; ly += dy;
          speed += (Math.min(1, Math.hypot(dx, dy) / Math.max(seconds, 0.004) / 4) - speed) * 0.08;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u('uRes'), canvas.width, canvas.height);
        gl.uniform2f(u('uLight'), lx, ly);
        gl.uniform1f(u('uTime'), time);
        gl.uniform1f(u('uSpeed'), speed);
        gl.uniform1f(u('uIntro'), intro);
        gl.uniform1f(u('uFade'), 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      let first = true;
      resizer = new ResizeObserver(() => {
        if (first) { first = false; return; }
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { cut(); wake(); }, 140);
      });
      resizer.observe(canvas);
      render(performance.now());
      setLive(true);
      done.current();
    })().catch(error => { console.error('Glass shader failed', error); if (alive) switchToStills(false); });

    return () => {
      alive = false;
      cancelAnimationFrame(request);
      window.clearTimeout(timer);
      observer.disconnect(); resizer?.disconnect();
      document.removeEventListener('visibilitychange', wake);
      canvas.removeEventListener('webglcontextlost', lost);
    };
  }, [quality, reducedMotion]);

  return (
    <div className="glass-name" aria-hidden="true">
      {quality === 'still'
        ? <p className="glass-name-still"><span>Brian</span> <span>Lu</span></p>
        : <canvas ref={canvasRef} data-live={live || undefined} />}
    </div>
  );
}
