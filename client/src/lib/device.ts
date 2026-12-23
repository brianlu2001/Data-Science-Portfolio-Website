import { useSyncExternalStore } from 'react';

/** How much a device is asked to draw. "still" shows prepared pictures instead of live 3D. */
export type Quality = 'high' | 'low' | 'still';

let pinned = false; // chosen in the address bar (?quality=high), for testing
function detect(): Quality {
  if (typeof window === 'undefined') return 'still';
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (forced === 'high' || forced === 'low' || forced === 'still') { pinned = true; return forced; }
  try { if (sessionStorage.getItem('portfolio-quality') === 'still') return 'still'; } catch { /* private mode */ }
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return 'still';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return 'still';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const weak = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4 || nav.connection?.saveData;
  return weak ? 'low' : 'high';
}

let quality: Quality | undefined;
const listeners = new Set<() => void>();
export const getQuality = () => (quality ??= detect());
/** The device could not keep up: switch to still pictures for the rest of this visit. */
export function switchToStills(remember = true) {
  if (quality === 'still') return;
  quality = 'still';
  if (remember) try { sessionStorage.setItem('portfolio-quality', 'still'); } catch { /* private mode */ }
  listeners.forEach(listener => listener());
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useQuality = () => useSyncExternalStore(subscribe, getQuality, () => 'still' as Quality);

/** Lowers or raises drawing resolution to hold a smooth frame rate. */
export class FrameBudget {
  scale = 1;
  private average = 16;
  private frames = 0;
  private strained = 0;
  constructor(private min = 0.45) {}
  tick(ms: number): 'ok' | 'resize' | 'give-up' {
    // Ignore the first frames (shader warm-up) and pauses such as tab switches.
    if (pinned || ++this.frames < 20 || ms > 400) return 'ok';
    this.average += (ms - this.average) * 0.06;
    if (this.average > 24 && this.scale > this.min) {
      this.scale = Math.max(this.min, this.scale * 0.8);
      this.average = 16;
      this.frames = 8;
      return 'resize';
    }
    this.strained = this.average > 55 ? this.strained + 1 : 0;
    return this.strained > 45 ? 'give-up' : 'ok';
  }
}

/** Shared pointer, tracked once for the whole site. */
export const pointer = { x: 0, y: 0, last: -1e9 };
if (typeof window !== 'undefined') {
  const track = (event: PointerEvent) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.last = performance.now();
  };
  window.addEventListener('pointermove', track, { passive: true });
  window.addEventListener('pointerdown', track, { passive: true });
}

/** Compiles without freezing the page where the browser supports it. */
export async function buildProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const program = gl.createProgram()!;
  const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return shader;
  });
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (parallel) {
    while (!gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(shaders.map(shader => gl.getShaderInfoLog(shader)).join('\n') || 'Shader link failed');
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  const locations = new Map<string, WebGLUniformLocation | null>();
  return (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name)!;
  };
}
