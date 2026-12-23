import { useSyncExternalStore } from 'react';
import type * as ToneModule from 'tone';
import { getQuality } from '@/lib/device';

/**
 * The site's live score. Recorded strings, piano, harp and glockenspiel
 * (public/audio/score, CC0) play a slow progression that never repeats exactly:
 * each project has its own chord, scrolling opens the strings up, and the piano
 * improvises from the current chord. Nothing downloads until sound is switched on.
 */
const BASE = '/audio/score/';
const STORAGE_KEY = 'portfolio-sound-v2';
const files = (name: string, notes: number[]) => Object.fromEntries(notes.map(note => [note, `${name}-${note}.mp3`]));

// One voicing per project, low to high (MIDI). They stay in one key so any order sounds intended.
const CHORDS = [
  [50, 57, 66, 69, 76], // D add9
  [47, 54, 62, 69, 73], // B minor 9
  [43, 50, 59, 66, 69], // G major 9
  [45, 52, 59, 66, 73], // A 6/9
  [40, 52, 59, 66, 67], // E minor 9
  [42, 49, 57, 64, 69], // F sharp minor 7
  [43, 50, 61, 66, 71], // G lydian
  [45, 52, 57, 62, 71], // A sus
];
const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81]; // D major pentatonic, always safe over the chords

type State = 'off' | 'loading' | 'on';
type Rig = {
  Tone: typeof ToneModule;
  master: ToneModule.Gain;
  filter: ToneModule.Filter;
  strings: ToneModule.Sampler; piano: ToneModule.Sampler; harp: ToneModule.Sampler; glock: ToneModule.Sampler;
  bell: ToneModule.Player;
};

let state: State = 'off';
let rig: Rig | null = null;
let building: Promise<Rig> | null = null;
let chord = 0, energy = 0, timers: number[] = [], sounding: number[] = [], hovered = 0;
const listeners = new Set<() => void>();
const set = (next: State) => { state = next; listeners.forEach(listener => listener()); };
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

async function build(context: AudioContext): Promise<Rig> {
  const Tone = await import('tone');
  Tone.setContext(context);
  const light = getQuality() !== 'high';
  const master = new Tone.Gain(0);
  const limiter = new Tone.Limiter(-3).toDestination();
  master.chain(new Tone.Compressor({ threshold: -22, ratio: 2.5, attack: 0.05, release: 0.4 }), limiter);
  const reverb = new Tone.Reverb({ decay: light ? 3.5 : 7, preDelay: 0.03, wet: 1 });
  const hall = new Tone.Gain(0.55).connect(reverb);
  reverb.connect(master);
  const filter = new Tone.Filter({ frequency: 700, type: 'lowpass', rolloff: -12, Q: 0.4 });
  const widen = new Tone.Chorus({ frequency: 0.18, delayTime: 6, depth: 0.5, spread: 180, wet: 0.45 }).start();
  filter.connect(widen); widen.connect(master); widen.connect(hall);
  const echo = new Tone.FeedbackDelay({ delayTime: 0.62, feedback: 0.34, wet: 1 });
  const echoSend = new Tone.Gain(0.26).connect(echo);
  echo.connect(hall); echo.connect(master);
  const voice = (urls: Record<string, string>, attack: number, release: number, volume: number) =>
    new Tone.Sampler({ urls, baseUrl: BASE, attack, release, volume });
  const strings = voice(files('strings', [43, 50, 57, 62, 69, 76]), 1.8, 3.6, -13).connect(filter);
  const piano = voice(files('piano', [37, 49, 57, 65, 73, 81]), 0.004, 2.6, -9);
  const harp = voice(files('harp', [45, 52, 59, 65, 72, 79]), 0, 1.8, -13);
  const glock = voice(files('glock', [79, 91]), 0, 2, -21);
  for (const node of [piano, harp, glock]) { node.connect(master); node.connect(hall); node.connect(echoSend); }
  const bell = new Tone.Player({ url: `${BASE}bell.mp3`, volume: -24, playbackRate: 0.5 }).connect(hall);
  await Promise.all([Tone.loaded(), reverb.ready]);
  return { Tone, master, filter, strings, piano, harp, glock, bell };
}

const later = (seconds: number, run: () => void) => {
  const id = window.setTimeout(() => { timers = timers.filter(timer => timer !== id); if (state === 'on') run(); }, seconds * 1000);
  timers.push(id);
};
const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

/** Lets the old chord breathe out while the new one swells in, one player at a time. */
function bow(seconds = 0) {
  if (!rig) return;
  const now = rig.Tone.now() + seconds, notes = CHORDS[chord];
  if (sounding.length) rig.strings.triggerRelease(sounding.map(hz), now + 0.5);
  notes.forEach((note, i) => rig!.strings.triggerAttack(hz(note), now + i * 0.16 + Math.random() * 0.12, 0.42 + Math.random() * 0.16 - i * 0.03));
  sounding = notes;
}
let bowTimer = 0;
function keepBowing() {
  window.clearTimeout(bowTimer);
  bow();
  // Samples last about seven seconds, so a fresh bow stroke overlaps the last one.
  bowTimer = window.setTimeout(() => { if (state === 'on') keepBowing(); }, 5200 + Math.random() * 700);
}
function phrase() {
  if (!rig) return;
  const now = rig.Tone.now(), tones = CHORDS[chord].map(note => note + 12).filter(note => note < 88);
  let at = 0.05, note = pick(tones);
  const length = 2 + Math.floor(Math.random() * 4);
  for (let i = 0; i < length; i++) {
    rig.piano.triggerAttackRelease(hz(note), 3.5, now + at, 0.28 + Math.random() * 0.3);
    if (i === 0 && Math.random() < 0.5) rig.piano.triggerAttackRelease(hz(CHORDS[chord][0]), 4, now + at, 0.3);
    at += pick([0.31, 0.62, 0.62, 0.93, 1.24]);
    // Move mostly by step, and end on a chord tone.
    const near = SCALE.reduce((best, tone, index) => (Math.abs(tone + 12 - note) < Math.abs(SCALE[best] + 12 - note) ? index : best), 0);
    note = i === length - 2 ? pick(tones) : SCALE[Math.max(0, Math.min(SCALE.length - 1, near + pick([-2, -1, -1, 1, 1, 2])))] + 12;
  }
  later(at + 2.4 + Math.random() * 4.5, phrase);
}
let calming = 0;
function settle() {
  energy *= 0.8;
  if (rig && state === 'on') rig.filter.frequency.rampTo(620 + energy * 3400, 0.35);
}

let context: AudioContext | null = null;
async function start() {
  if (state !== 'off') return;
  set('loading');
  try {
    // Created and resumed inside the tap itself: phones refuse it once a download has been awaited.
    context ??= new AudioContext({ latencyHint: 'playback' });
    void context.resume();
    rig = await (building ??= build(context));
    if (context.state !== 'running') await context.resume();
  } catch (error) {
    console.warn('Sound could not start', error);
    building = null;
    return set('off');
  }
  if ((state as State) !== 'loading') return; // switched off while loading
  set('on');
  rig.master.gain.cancelScheduledValues(rig.Tone.now());
  rig.master.gain.rampTo(0.9, 1.4);
  try { rig.bell.start(); } catch { /* already ringing */ }
  keepBowing();
  later(1.8, phrase);
  calming = window.setInterval(settle, 220);
}
function stop() {
  const wasOn = state === 'on';
  set('off');
  timers.forEach(id => window.clearTimeout(id)); timers = [];
  window.clearTimeout(bowTimer); window.clearInterval(calming);
  if (rig && wasOn) {
    rig.master.gain.rampTo(0, 0.5);
    rig.strings.releaseAll(rig.Tone.now() + 0.4);
    sounding = [];
  }
}

export const score = {
  toggle() {
    const enable = state === 'off';
    try { localStorage.setItem(STORAGE_KEY, String(enable)); } catch { /* applies to this visit only */ }
    if (enable) void start(); else stop();
  },
  /** A new project came into view: change the harmony and mark it with a soft harp turn. */
  project(index: number) {
    const next = index % CHORDS.length;
    if (next === chord) return;
    chord = next;
    if (state !== 'on' || !rig) return;
    keepBowing();
    const now = rig.Tone.now();
    CHORDS[chord].slice(1).forEach((note, i) => rig!.harp.triggerAttackRelease(hz(note + 12), 3, now + 0.04 + i * 0.085, 0.3 + i * 0.05));
  },
  /** Scroll or cursor movement, 0..1. */
  move(amount: number) { energy = Math.min(1, Math.max(energy, amount)); },
  hover() {
    if (state !== 'on' || !rig) return;
    const notes = CHORDS[chord];
    rig.harp.triggerAttackRelease(hz(notes[1 + (hovered++ % (notes.length - 1))] + 12), 2.5, undefined, 0.32);
  },
  /** The metal was struck, or something was opened. */
  strike() {
    if (state !== 'on' || !rig) return;
    const now = rig.Tone.now(), notes = CHORDS[chord];
    rig.glock.triggerAttackRelease(hz(notes[2] + 24), 3, now, 0.5);
    rig.piano.triggerAttackRelease([hz(notes[0]), hz(notes[1])], 3, now, 0.4);
    energy = 1;
  },
};

if (typeof window !== 'undefined') {
  // Someone who left sound on gets it back, but browsers only allow it after a first tap or key press.
  let wanted = false;
  try { wanted = localStorage.getItem(STORAGE_KEY) === 'true'; } catch { /* private mode */ }
  if (wanted) {
    const resume = (event: Event) => {
      window.removeEventListener('pointerup', resume); window.removeEventListener('keydown', resume);
      if (!(event.target instanceof Element && event.target.closest('[data-audio-toggle]'))) void start();
    };
    window.addEventListener('pointerup', resume); window.addEventListener('keydown', resume);
  }
  document.addEventListener('visibilitychange', () => {
    if (!rig || state !== 'on') return;
    rig.master.gain.rampTo(document.hidden ? 0 : 0.9, 0.6);
  });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useSound = () => useSyncExternalStore(subscribe, () => state, () => 'off' as State);
