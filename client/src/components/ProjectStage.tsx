import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Project } from '@shared/schema';
import { score } from '@/audio/score';
import { usePortfolioMotion } from '@/hooks/usePortfolioMotion';
import { scrollToY } from '@/hooks/useSmoothScroll';
import { useQuality } from '@/lib/device';
import { metal } from '@/metal/engine';
import { formFor } from '@/metal/forms';
import Poster from '@/metal/Poster';

const STEP = 0.85; // screens of scrolling per project
const SIDE_BY_SIDE = '(min-width: 640px) and (min-aspect-ratio: 1/1)';
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface StageHandle { goTo: (index: number, immediate?: boolean) => void }
interface Props { projects: Project[]; showViewButton: boolean; onView: (project: Project) => void }

/**
 * Pinned stage: one piece of metal that becomes each project as you scroll.
 * Scroll position chooses the project; the metal follows it on a spring, so stepped
 * wheels, trackpads, touch and keyboards all give the same continuous movement.
 * Stopping between two projects always finishes the move that was started, and the page
 * itself glides there too, so every new scroll begins on a project.
 */
const ProjectStage = forwardRef<StageHandle, Props>(function ProjectStage({ projects, showViewButton, onView }, ref) {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const panels = useRef<Array<HTMLElement | null>>([]);
  const posters = useRef<Array<HTMLElement | null>>([]);
  const ticks = useRef<Array<HTMLElement | null>>([]);
  const number = useRef<HTMLSpanElement>(null);
  const views = useRef<Array<{ x: number; y: number; size: number }>>([]);
  const base = useRef(1);
  const motion = useRef({ pos: 0, velocity: 0, text: 0, textVelocity: 0, raw: 0, direction: 1, idle: 1, held: false, commit: null as number | null, shown: -1, leap: null as null | { from: number; to: number; t: number } });
  const [active, setActive] = useState(0);
  const quality = useQuality();
  const { reducedMotion } = usePortfolioMotion();
  const forms = useMemo(() => projects.map(formFor), [projects]);
  const count = projects.length;

  const goTo = (index: number, immediate = false, duration = 1.4) => {
    if (!track.current || !stage.current) return;
    const top = track.current.getBoundingClientRect().top + window.scrollY;
    scrollToY(top + index * STEP * stage.current.clientHeight, immediate, duration);
    if (immediate) Object.assign(motion.current, { pos: index, text: index, raw: index, leap: null, commit: null });
  };
  useImperativeHandle(ref, () => ({ goTo: (index, immediate) => { motion.current.commit = null; goTo(index, immediate); } }));

  // A new gesture always takes over from a glide in progress, and nothing moves under a resting finger.
  useEffect(() => {
    const m = motion.current;
    const take = () => { m.commit = null; m.idle = 0; };
    const hold = () => { m.held = true; take(); };
    const release = (event: TouchEvent) => { m.held = event.touches.length > 0; m.idle = 0; };
    const down = (event: PointerEvent) => { if (event.pointerType === 'mouse' && event.clientX >= document.documentElement.clientWidth) { m.held = true; take(); } };
    const up = () => { m.held = false; };
    const passive = { passive: true } as const;
    window.addEventListener('wheel', take, passive); window.addEventListener('keydown', take);
    window.addEventListener('touchstart', hold, passive); window.addEventListener('touchend', release, passive); window.addEventListener('touchcancel', release, passive);
    window.addEventListener('pointerdown', down, passive); window.addEventListener('pointerup', up, passive);
    return () => {
      window.removeEventListener('wheel', take); window.removeEventListener('keydown', take);
      window.removeEventListener('touchstart', hold); window.removeEventListener('touchend', release); window.removeEventListener('touchcancel', release);
      window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up);
    };
  }, []);

  // Give every project's text the room it needs, and the metal whatever is left.
  useLayoutEffect(() => {
    const measure = () => {
      const box = stage.current;
      if (!box) return;
      const width = box.clientWidth, height = box.clientHeight, side = window.matchMedia(SIDE_BY_SIDE).matches;
      const short = height < 620, nav = side && short ? 50 : 60;
      const available = side ? height - nav - (short ? 8 : 24) : height * (short ? 0.745 : 0.68);
      views.current = panels.current.slice(0, count).map(panel => {
        if (!panel) return { x: width / 2, y: height / 2, size: width / 2 };
        panel.style.removeProperty('--lines');
        let fit = 1;
        do { panel.style.setProperty('--fit', String(fit)); fit -= 0.06; } while (panel.offsetHeight > available && fit > 0.74);
        const over = panel.offsetHeight - available;
        const text = panel.querySelector<HTMLElement>('.project-text');
        if (over > 0 && text) {
          const line = parseFloat(getComputedStyle(text).lineHeight) || 20;
          panel.style.setProperty('--lines', String(Math.max(3, Math.floor((text.offsetHeight - over) / line))));
        }
        if (side) {
          const size = Math.min(width * 0.56, height * 0.98);
          return { x: Math.max(width * 0.73, width - size * 0.56), y: height * 0.52, size };
        }
        const free = height - panel.offsetHeight - nav;
        return { x: width / 2, y: nav + free / 2 - 4, size: Math.min(width * 1.02, free * 1.16) };
      });
      base.current = Math.max(...views.current.map(view => view.size), 1);
      if (host.current) host.current.style.width = host.current.style.height = `${base.current}px`;
      place();
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (stage.current) observer.observe(stage.current);
    document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [projects, count, showViewButton]);

  /** Positions text and metal for the current state and returns the pose to draw. */
  function place() {
    const m = motion.current;
    let from = Math.floor(m.pos), to = Math.min(count - 1, from + 1), mix = m.pos - from;
    if (m.leap) { from = m.leap.from; to = m.leap.to; mix = m.leap.t; }
    if (mix < 0.0015) { mix = 0; to = from; }
    if (mix > 0.9985) { mix = 0; from = to; }
    const a = views.current[from], b = views.current[to];
    if (a && b && host.current) {
      const e = smooth(0, 1, mix), at = (p: number, q: number) => p + (q - p) * e;
      const size = at(a.size, b.size);
      host.current.style.transform = `translate3d(${at(a.x, b.x) - size / 2}px,${at(a.y, b.y) - size / 2}px,0) scale(${size / base.current})`;
    }
    // The words run on their own, quicker spring: in a fast scroll the metal goes straight to where you are
    // heading, while the titles of the projects in between still go by one at a time.
    let first = Math.floor(m.text), step = m.text - first;
    if (step < 0.0015) step = 0;
    if (step > 0.9985) { step = 0; first++; }
    for (let i = 0; i < count; i++) {
      const panel = panels.current[i], poster = posters.current[i], tick = ticks.current[i];
      const amount = i === first ? 1 - smooth(0.06, 0.42, step) : i === first + 1 ? smooth(0.58, 0.94, step) : 0;
      if (panel) {
        panel.style.opacity = String(amount);
        panel.style.transform = `translate3d(0,${(i > first ? 1 : -1) * (1 - amount) * 26}px,0)`;
        panel.style.pointerEvents = amount > 0.6 ? 'auto' : 'none';
        panel.style.visibility = amount ? 'visible' : 'hidden';
      }
      if (poster) poster.style.opacity = String(i === from && i === to ? 1 : i === from ? 1 - smooth(0.06, 0.42, mix) : i === to ? smooth(0.58, 0.94, mix) : 0);
      if (tick) {
        const near = Math.exp(-((i - m.text) ** 2) * 1.1);
        tick.style.transform = `scaleX(${0.3 + 0.7 * near})`;
        tick.style.opacity = String(0.34 + 0.66 * near);
      }
    }
    if (number.current) number.current.style.top = `${((m.text + 0.5) / count) * 100}%`;
    const now = Math.min(count - 1, Math.round(m.text));
    if (now !== m.shown) { m.shown = now; setActive(now); score.project(now); }
    return { from: forms[from] ?? 'blob', to: forms[to] ?? 'blob', mix };
  }

  const update = useRef((_seconds: number) => ({ from: forms[0], to: forms[0], mix: 0 }));
  update.current = seconds => {
    const m = motion.current;
    if (track.current && stage.current) {
      const place = -track.current.getBoundingClientRect().top / (STEP * stage.current.clientHeight);
      const raw = Math.min(count - 1, Math.max(0, place)), moved = Math.abs(raw - m.raw);
      if (moved > 0.0008 && m.commit === null) m.direction = raw > m.raw ? 1 : -1;
      m.raw = raw;
      m.idle = moved > 0.0008 ? 0 : m.idle + seconds;
      if (moved > 0.0008) score.move(Math.min(1, moved * 14));
      const whole = Math.floor(raw), part = raw - whole, down = m.direction > 0;
      // Once the hand stops, finish what it started: a small push is enough to reach the next project.
      if (m.idle > 0.13 && !m.held && m.commit === null && !reducedMotion && place > 0 && place < count - 1) {
        const next = part < 0.05 ? whole : part > 0.95 ? whole + 1 : down ? whole + 1 : whole;
        if (Math.abs(raw - next) > 0.004) { m.commit = next; goTo(next, false, 0.35 + 0.5 * Math.abs(raw - next)); }
      }
      if (m.commit !== null && Math.abs(raw - m.commit) < 0.004) m.commit = null;
      const target = m.commit ?? (reducedMotion ? Math.round(raw) : whole + (down ? smooth(0.05, 0.7, part) : smooth(0.3, 0.95, part)));
      if (reducedMotion) { m.pos = m.text = target; m.velocity = m.textVelocity = 0; m.leap = null; }
      else {
        const quick = 13, x = m.text - target, decay = Math.exp(-quick * seconds), carry = (m.textVelocity + quick * x) * seconds;
        m.textVelocity = (m.textVelocity - quick * carry) * decay;
        m.text = Math.min(count - 1, Math.max(0, target + (x + carry) * decay));
      }
      if (!reducedMotion && m.leap) {
        if (m.leap.t < 0.35 && Math.round(target) !== m.leap.from) m.leap.to = Math.round(target);
        m.leap.t += seconds / 1.05;
        if (m.leap.t >= 1) { m.pos = m.leap.to; m.velocity = 0; m.leap = null; }
      } else if (!reducedMotion && Math.abs(target - m.pos) > 1.35) {
        m.leap = { from: Math.round(m.pos), to: Math.round(target), t: 0 };
      } else if (!reducedMotion) {
        // Critically damped spring: no overshoot, no steps.
        const omega = 8.5, x = m.pos - target, decay = Math.exp(-omega * seconds), carry = (m.velocity + omega * x) * seconds;
        m.velocity = (m.velocity - omega * carry) * decay;
        m.pos = Math.min(count - 1, Math.max(0, target + (x + carry) * decay));
      }
    }
    return place();
  };

  // Live metal: the engine calls back every frame.
  const live = quality !== 'still';
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!live || !host.current) return;
    const engine = metal();
    const detach = engine.attach(host.current, seconds => update.current(seconds), reducedMotion, () => setReady(true));
    const wake = () => engine.wake();
    if (reducedMotion) window.addEventListener('scroll', wake, { passive: true });
    return () => { window.removeEventListener('scroll', wake); detach(); setReady(false); };
  }, [live, reducedMotion, forms]);

  // Still pictures: the same movement, without WebGL.
  useEffect(() => {
    if (live && ready) return;
    let request = 0, last = 0, alive = true;
    const run = (now: number) => {
      if (!alive) return;
      const seconds = last ? Math.min(50, now - last) / 1000 : 0.016;
      last = now;
      update.current(seconds);
      const m = motion.current;
      const resting = m.idle > 0.4 && !m.leap && Math.abs(m.velocity) < 0.001 && m.commit === null && Math.abs(m.pos - Math.round(m.raw)) < 0.002 && Math.abs(m.text - m.pos) < 0.002;
      request = resting ? 0 : requestAnimationFrame(run);
      if (resting) last = 0;
    };
    const wake = () => { motion.current.idle = 0; if (!request) request = requestAnimationFrame(run); };
    wake();
    window.addEventListener('scroll', wake, { passive: true });
    return () => { alive = false; cancelAnimationFrame(request); window.removeEventListener('scroll', wake); };
  }, [live, ready, reducedMotion, forms]);

  useEffect(() => {
    if (!live) return;
    for (const near of [active, active + 1, active - 1]) if (forms[near]) metal().prepare(forms[near]);
  }, [active, forms, live]);

  return (
    <div ref={track} className="stage-track" style={{ height: `calc(var(--screen) * ${1 + (count - 1) * STEP})` }}>
      <div ref={stage} className="stage">
        <div className="stage-glow" aria-hidden="true" />
        <div ref={host} className="stage-metal" onPointerDown={() => score.strike()}>
          {(!live || !ready) && forms.map((form, i) => Math.abs(i - active) < 2 && (
            <Poster key={i} ref={element => { posters.current[i] = element; if (element) element.style.opacity = i === active ? '1' : '0'; }} form={form} />
          ))}
        </div>
        {projects.map((project, i) => (
          <article key={project.id} ref={element => { panels.current[i] = element; }} className="project-panel" aria-current={i === active || undefined}
            onFocus={() => { if (i !== motion.current.shown) goTo(i); }}>
            {project.category && <p className="project-category">{project.category}</p>}
            <h3>{project.title}</h3>
            <div className="project-text"><ReactMarkdown>{project.simplifiedDescription}</ReactMarkdown></div>
            <ul className="tags">{project.technologies.map(tech => <li key={tech}>{tech}</li>)}</ul>
            {showViewButton && <button type="button" className="primary-button" onClick={() => onView(project)}>View Full Project</button>}
          </article>
        ))}
        {count > 1 && (
          // The list above the stage is the keyboard and screen-reader way to jump; this is the visual one.
          <div className="stage-rail" aria-hidden="true">
            {projects.map((project, i) => (
              <button key={project.id} type="button" tabIndex={-1} onClick={() => { motion.current.commit = null; goTo(i); }}>
                <i ref={element => { ticks.current[i] = element; }} />
                <small>{project.title}</small>
              </button>
            ))}
            <span ref={number} className="stage-number"><b>{active + 1}</b> / {count}</span>
          </div>
        )}
      </div>
    </div>
  );
});
export default ProjectStage;
