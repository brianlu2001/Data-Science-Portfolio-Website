import { useEffect, useRef, useState } from 'react';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';
import { FrameBudget, buildProgram, getQuality, switchToStills, useQuality } from '@/lib/device';
import { VERTEX } from '@/metal/shader';
import { PANE } from './shaders';

const IW = 96, IH = 60;

/** The project image behind ribbed glass. Moving over it stirs the glass clear; the button clears it fully. */
export default function GlassPane({ src, alt }: { src: string; alt: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const quality = useQuality();
  const { reducedMotion } = usePortfolioMotion();
  const [glass, setGlass] = useState(false);
  const [clear, setClear] = useState(false);
  const clearTarget = useRef(0);
  const wakeRef = useRef<() => void>(() => {});
  clearTarget.current = clear ? 1 : 0;
  useEffect(() => { wakeRef.current(); }, [clear]);

  useEffect(() => {
    const canvas = canvasRef.current, shown = imageRef.current;
    if (quality === 'still' || !canvas || !shown) return;
    let alive = true, request = 0, visible = false, last = 0, time = 4, clearing = clearTarget.current;
    let render: ((now: number) => void) | undefined;
    let px = 0.5, py = 0.5, aimX = 0.5, aimY = 0.5, over = false;
    let ink = new Float32Array(IW * IH), next = new Float32Array(IW * IH);
    const vx = new Float32Array(IW * IH), vy = new Float32Array(IW * IH), bytes = new Uint8Array(IW * IH);
    const budget = new FrameBudget(0.5);
    const wake = () => { if (!request && render && visible && !document.hidden) { last = 0; request = requestAnimationFrame(render); } };
    wakeRef.current = wake;
    const move = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      aimX = (event.clientX - box.left) / box.width; aimY = 1 - (event.clientY - box.top) / box.height;
      if (!over) { px = aimX; py = aimY; over = true; }
      wake();
    };
    const leave = () => { over = false; };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerdown', move); canvas.addEventListener('pointerleave', leave);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', wake);
    const lost = (event: Event) => { event.preventDefault(); if (alive) setGlass(false); };
    canvas.addEventListener('webglcontextlost', lost);
    let resizer: ResizeObserver | undefined;

    // Images on other sites can only be used as glass if that site allows it. If not, the plain image stays.
    const image = new Image();
    if (new URL(src, location.href).origin !== location.origin) image.crossOrigin = 'anonymous';
    image.src = src;
    void (async () => {
      await image.decode();
      if (!alive) return;
      const sample = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const copy = document.createElement('canvas');
      copy.width = Math.max(2, Math.round(image.naturalWidth * scale)); copy.height = Math.max(2, Math.round(image.naturalHeight * scale));
      const ctx = copy.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, copy.width, copy.height); // transparent logos sit on white
      ctx.drawImage(image, 0, 0, copy.width, copy.height);
      sample.drawImage(copy, 0, 0, 24, 24);
      const dots = sample.getImageData(0, 0, 24, 24).data; // throws if the image is not shareable
      let light = 0;
      for (let i = 0; i < dots.length; i += 4) light += (dots[i] + dots[i + 1] + dots[i + 2]) / 765 / 576;

      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
      if (!gl) return;
      const u = await buildProgram(gl, VERTEX, PANE);
      if (!alive) return;
      const texture = (unit: number) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      };
      texture(0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, copy);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      texture(1);
      gl.uniform1i(u('uImage'), 0); gl.uniform1i(u('uInk'), 1);
      gl.uniform1f(u('uInvert'), light > 0.58 ? 1 : 0);

      const resize = () => {
        const width = canvas.clientWidth, height = canvas.clientHeight;
        if (!width || !height) return;
        const cap = getQuality() === 'high' ? 1.4e6 : 7e5;
        const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(cap / (width * height))) * budget.scale;
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
        wake();
      };
      const stir = (dx: number, dy: number) => {
        const cx = px * IW, cy = py * IH, push = over ? Math.min(1, Math.hypot(dx, dy) * 60) : 0;
        for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
          const i = y * IW + x, a = x - cx, b = y - cy, g = over ? Math.exp(-(a * a + b * b) / 26) : 0;
          vx[i] = vx[i] * 0.95 + dx * g * 52; vy[i] = vy[i] * 0.95 + dy * g * 34;
          const sx = Math.max(1, Math.min(IW - 2.01, x - vx[i])), sy = Math.max(1, Math.min(IH - 2.01, y - vy[i]));
          const X = sx | 0, Y = sy | 0, fx = sx - X, fy = sy - Y, j = Y * IW + X;
          const s = (ink[j] * (1 - fx) + ink[j + 1] * fx) * (1 - fy) + (ink[j + IW] * (1 - fx) + ink[j + IW + 1] * fx) * fy;
          const around = (ink[Math.max(0, i - 1)] + ink[Math.min(IW * IH - 1, i + 1)] + ink[Math.max(0, i - IW)] + ink[Math.min(IW * IH - 1, i + IW)]) / 4;
          next[i] = Math.min(1, (s * 0.86 + around * 0.14) * 0.988 + g * (0.05 + 0.4 * push));
          bytes[i] = next[i] * 255;
        }
        [ink, next] = [next, ink];
      };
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
        }
        const step = reducedMotion ? 1 : 1 - Math.exp(-seconds * 12), dx = (aimX - px) * step, dy = (aimY - py) * step;
        px += dx; py += dy;
        clearing += (clearTarget.current - clearing) * (reducedMotion ? 1 : 1 - Math.exp(-seconds * 5));
        stir(dx, dy);
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, IW, IH, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
        // The ribs loosen as the image reaches the middle of the screen.
        const box = canvas.getBoundingClientRect();
        const wave = Math.min(1, Math.abs((box.top + box.height / 2) / window.innerHeight - 0.5) * 1.6);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u('uRes'), canvas.width, canvas.height);
        gl.uniform2f(u('uLight'), px * 2 - 1, py * 2 - 1);
        gl.uniform1f(u('uTime'), time);
        gl.uniform1f(u('uClear'), clearing);
        gl.uniform1f(u('uWave'), reducedMotion ? 0 : wave);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      resizer = new ResizeObserver(resize);
      resizer.observe(canvas);
      resize();
      setGlass(true);
      wake();
    })().catch(() => { /* keep the plain image */ });

    return () => {
      alive = false;
      cancelAnimationFrame(request);
      wakeRef.current = () => {};
      observer.disconnect(); resizer?.disconnect();
      document.removeEventListener('visibilitychange', wake);
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerdown', move); canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('webglcontextlost', lost);
      setGlass(false);
    };
  }, [src, quality, reducedMotion]);

  return (
    <figure className="glass-pane">
      <div className="glass-pane-frame">
        <img ref={imageRef} src={src} alt={alt} />
        {quality !== 'still' && <canvas ref={canvasRef} data-live={glass || undefined} aria-hidden="true" />}
      </div>
      {glass && <button type="button" className="quiet-button" aria-pressed={clear} onClick={() => setClear(value => !value)}>{clear ? 'Bring back the glass' : 'Show the clear image'}</button>}
    </figure>
  );
}
