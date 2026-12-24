import { FrameBudget, buildProgram, getQuality, pointer, switchToStills } from '@/lib/device';
import { TEXELS, compile } from '@shared/model';
import { fragment, VERTEX } from './shader';
import { SHAPES, hasModels, isModelled, isOutline, modelOf, type FormKey } from './forms';
import { FIELD, loadOutline } from './outline';

export interface Pose { from: FormKey; to: FormKey; mix: number }
type Update = (seconds: number, now: number) => Pose;

/**
 * One WebGL canvas shared by every page. Pages lend it a host element and tell it
 * which form to show, so the metal is compiled once and never exists twice.
 */
class MetalEngine {
  readonly canvas = document.createElement('canvas');
  ready = false;
  private gl: WebGL2RenderingContext | null = null;
  private uniform!: (name: string) => WebGLUniformLocation;
  private host: HTMLElement | null = null;
  private update: Update | null = null;
  private observer: IntersectionObserver;
  private resizer: ResizeObserver;
  private visible = false;
  private still = false;
  private request = 0;
  private started = false;
  private budget = new FrameBudget();
  private marks = new Map<string, WebGLTexture | null>();
  private last = 0;
  private frame = 0;
  private time = 4;
  private presence = 0;
  private lx = 0.3; private ly = 0.25;
  private tx = 0; private ty = 0; private touchOn = 0; private speed = 0;
  private kickAt = 0; private kickSpeed = 0;
  private solids = new Map<string, { field: WebGLTexture; near: WebGLTexture; parts: WebGLTexture; count: number; head: Float32Array } | null>();
  private withModels = false; private upgrading = false;
  private worker: Worker | null = null; private jobs = new Map<number, (made: { field: Float32Array; near: Uint32Array }) => void>();
  private onReady = new Set<() => void>();

  constructor() {
    this.canvas.className = 'metal-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.observer = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; this.wake(); }, { rootMargin: '80px' });
    this.resizer = new ResizeObserver(() => this.resize());
    this.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); switchToStills(false); });
    this.canvas.addEventListener('pointerdown', () => this.kick());
    document.addEventListener('visibilitychange', () => this.wake());
  }

  attach(host: HTMLElement, update: Update, still: boolean, onReady: () => void) {
    this.host = host; this.update = update; this.still = still;
    host.appendChild(this.canvas);
    this.presence = still ? 1 : 0;
    this.touchOn = 0; this.kickAt = this.kickSpeed = 0;
    this.observer.observe(this.canvas); this.resizer.observe(this.canvas);
    if (this.ready) onReady(); else this.onReady.add(onReady);
    void this.start();
    this.wake();
    return () => {
      this.onReady.delete(onReady);
      if (this.host !== host) return;
      this.observer.unobserve(this.canvas); this.resizer.unobserve(this.canvas);
      this.canvas.remove();
      this.host = this.update = null; this.visible = false;
    };
  }

  private async start() {
    if (this.started) return;
    this.started = true;
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return switchToStills(false);
    this.withModels ||= hasModels();
    try {
      this.uniform = await buildProgram(gl, VERTEX, fragment(this.withModels)) as typeof this.uniform;
    } catch (error) {
      console.error('Metal shader failed', error);
      return switchToStills(false);
    }
    this.gl = gl;
    this.wire();
    this.ready = true;
    this.resize();
    this.onReady.forEach(callback => callback());
    this.onReady.clear();
    this.wake();
  }

  /** Tells the program which texture unit holds what. */
  private wire() {
    ['uMarkA', 'uMarkB', 'uFieldA', 'uFieldB', 'uPartsA', 'uPartsB', 'uNearA', 'uNearB'].forEach((name, i) => this.gl!.uniform1i(this.uniform(name), i < 2 ? i : i + 1));
  }

  /** The first modelled object needs a longer program. The current one keeps drawing until it is ready. */
  private async upgrade() {
    this.withModels = true;
    if (!this.started) return;
    // Never swap programs in the middle of a frame.
    do { if (getQuality() === 'still') return; await new Promise(resolve => setTimeout(resolve, 50)); } while (!this.ready);
    this.upgrading = true;
    try { this.uniform = await buildProgram(this.gl!, VERTEX, fragment(true)) as typeof this.uniform; this.wire(); }
    catch (error) { console.error('Metal shader failed', error); return switchToStills(false); }
    this.upgrading = false;
    this.wake();
  }

  private bake(rows: Float32Array, size: number) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { this.jobs.get(data.id)?.(data); this.jobs.delete(data.id); };
      this.worker.onerror = () => switchToStills(false);
    }
    const id = this.solids.size;
    return new Promise<{ field: Float32Array; near: Uint32Array }>(resolve => { this.jobs.set(id, resolve); this.worker!.postMessage({ id, rows, size }); });
  }

  private async prepareModel(key: FormKey) {
    if (this.solids.has(key)) return;
    const icon = modelOf(key);
    if (!icon) return;
    this.solids.set(key, null);
    if (!this.withModels) void this.upgrade();
    const rows = compile(icon.model), size = getQuality() === 'high' ? 72 : 56, { field, near } = await this.bake(rows, size), gl = this.gl;
    if (!gl) { this.solids.delete(key); return; }
    const texture = (target: number, filter: number) => {
      const made = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(target, made);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, name, value);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      return made;
    };
    const volume = texture(gl.TEXTURE_3D, gl.LINEAR);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, size, size, size, 0, gl.RED, gl.FLOAT, field);
    const nearby = texture(gl.TEXTURE_3D, gl.NEAREST);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R32UI, 48, 48, 48, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, near);
    const parts = texture(gl.TEXTURE_2D, gl.NEAREST), count = icon.model.parts.length;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TEXELS, count + 1, 0, gl.RGBA, gl.FLOAT, rows);
    this.solids.set(key, { field: volume, near: nearby, parts, count, head: rows.slice(0, 16) });
    this.wake();
  }

  /** Loads a logo ahead of time so it is ready before it scrolls in. */
  prepare(key: FormKey) {
    if (isModelled(key)) return void this.prepareModel(key);
    if (!isOutline(key) || this.marks.has(key)) return;
    this.marks.set(key, null);
    loadOutline(key).then(field => {
      const gl = this.gl;
      if (!gl) { this.marks.delete(key); return; }
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, FIELD, FIELD, 0, gl.RG, gl.FLOAT, field);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, name, value);
      }
      this.marks.set(key, texture);
      this.wake();
    }).catch(error => console.warn(error));
  }

  kick() { if (!this.still) this.kickSpeed = 9; }

  private resize() {
    const css = this.canvas.clientWidth;
    if (!css) return;
    const cap = getQuality() === 'high' ? 940 : 560;
    const size = Math.max(64, Math.round(Math.min(cap, css * Math.min(window.devicePixelRatio || 1, 1.5)) * this.budget.scale));
    if (this.canvas.width !== size || this.canvas.height !== size) { this.canvas.width = this.canvas.height = size; this.wake(); }
  }

  wake() {
    if (this.request || !this.visible || !this.update || document.hidden) return;
    this.last = 0;
    this.request = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.request = 0;
    if (!this.visible || !this.update || document.hidden || getQuality() === 'still') return;
    const elapsed = this.last ? now - this.last : 16;
    this.last = now;
    const seconds = Math.min(elapsed, 50) / 1000;
    const pose = this.update(seconds, now);
    // With motion switched off, draw only when something asks for it.
    if (!this.still) this.request = requestAnimationFrame(this.tick);
    if (!this.ready) return;
    // Nobody has touched the page for a while: half the frame rate saves battery.
    if (now - pointer.last > 25000 && pose.mix === 0 && ++this.frame % 2) return;
    if (!this.still) {
      const verdict = this.budget.tick(elapsed);
      if (verdict === 'resize') this.resize();
      if (verdict === 'give-up') return switchToStills();
    }
    this.draw(pose, seconds, now);
  };

  private draw(pose: Pose, seconds: number, now: number) {
    const gl = this.gl!, u = this.uniform, ease = (rate: number) => 1 - Math.exp(-seconds * rate);
    if (!this.still) {
      this.time += seconds;
      this.presence += (1 - this.presence) * ease(3.2);
      // The light drifts by itself until there is a cursor to follow.
      const idle = now - pointer.last > 6000;
      const aimX = idle ? 0.4 * Math.sin(now / 2300) : (pointer.x / window.innerWidth) * 2 - 1;
      const aimY = idle ? 0.35 * Math.cos(now / 3100) + 0.1 : 1 - (pointer.y / window.innerHeight) * 2;
      this.lx += (aimX - this.lx) * ease(5); this.ly += (aimY - this.ly) * ease(5);
      const box = this.canvas.getBoundingClientRect();
      const px = ((pointer.x - box.left) / box.width) * 2 - 1, py = 1 - ((pointer.y - box.top) / box.height) * 2;
      const near = now - pointer.last < 2500 && Math.hypot(px, py) < 1.05;
      if (near) {
        if (this.touchOn < 0.05) { this.tx = px; this.ty = py; }
        const step = ease(9), dx = (px - this.tx) * step, dy = (py - this.ty) * step;
        this.tx += dx; this.ty += dy;
        this.speed += (Math.min(1, Math.hypot(dx, dy) / Math.max(seconds, 0.004) / 3) - this.speed) * ease(6);
      } else this.speed *= 1 - ease(3);
      this.touchOn += ((near ? 1 : 0) - this.touchOn) * ease(near ? 5 : 3);
      this.kickSpeed += (-this.kickAt * 95 - this.kickSpeed * 3.2) * seconds;
      this.kickAt += this.kickSpeed * seconds;
    } else this.touchOn = 0;

    const index = (key: FormKey, unit: number) => {
      if (isModelled(key)) {
        const solid = this.solids.get(key);
        // Until everything is loaded, the object is still a drop of metal.
        if (!solid || !this.withModels || this.upgrading) { this.prepare(key); return 0; }
        gl.activeTexture(gl.TEXTURE3 + unit); gl.bindTexture(gl.TEXTURE_3D, solid.field);
        gl.activeTexture(gl.TEXTURE5 + unit); gl.bindTexture(gl.TEXTURE_2D, solid.parts);
        gl.activeTexture(gl.TEXTURE7 + unit); gl.bindTexture(gl.TEXTURE_3D, solid.near);
        gl.uniform1i(u(unit ? 'uCountB' : 'uCountA'), solid.count);
        gl.uniform4fv(u(unit ? 'uHeadB[0]' : 'uHeadA[0]'), solid.head);
        return SHAPES.indexOf('model');
      }
      if (!isOutline(key)) return SHAPES.indexOf(key as (typeof SHAPES)[number]);
      const texture = this.marks.get(key);
      if (!texture) { this.prepare(key); return 0; }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      return 1;
    };
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1i(u('uFrom'), index(pose.from, 0));
    gl.uniform1i(u('uTo'), index(pose.to, 1));
    gl.uniform1f(u('uMix'), pose.mix);
    gl.uniform2f(u('uRes'), this.canvas.width, this.canvas.height);
    gl.uniform2f(u('uLight'), this.lx, this.ly);
    gl.uniform2f(u('uTouch'), this.tx, this.ty);
    gl.uniform1f(u('uTouchOn'), this.touchOn);
    gl.uniform1f(u('uTime'), this.time);
    gl.uniform1f(u('uKick'), this.kickAt);
    gl.uniform1f(u('uSpeed'), this.speed);
    gl.uniform1f(u('uTurn'), pose.mix * Math.PI * 2);
    gl.uniform1f(u('uPresence'), this.presence);
    gl.uniform1f(u('uLean'), 0);
    gl.uniform1i(u('uSteps'), getQuality() === 'high' ? 72 : 44);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

let engine: MetalEngine | undefined;
export const metal = () => (engine ??= new MetalEngine());
