import type { ProjectIcon } from '../shared/icon.js';
import { DRAWINGS } from './icon-library.js';
import { family, type IconProject } from './icons.js';

interface Drawing { name: string; tags: string[]; path?: string }
let all: Drawing[] | undefined;
export const drawings = () => (all ??= [
  // Forms modelled for this site, which move by themselves.
  { name: 'wave', tags: ['audio', 'sound', 'music', 'voice', 'speech', 'song'] },
  { name: 'lattice', tags: ['matrix', 'grid', 'cluster', 'recommend', 'recommender', 'collaborative', 'factorization'] },
  { name: 'network', tags: ['graph', 'agent', 'agents', 'orchestration', 'multi-agent', 'nodes'] },
  ...DRAWINGS.trim().split('\n').map(line => { const [name, tags, path] = line.split('|'); return { name, tags: tags.split(','), path }; }),
]);
const asIcon = (drawing: Drawing): ProjectIcon => drawing.path
  ? { form: `cast:${drawing.name}`, path: drawing.path, kind: 'drawing' } : { form: drawing.name, kind: 'drawing' };
export function drawingNamed(name: string): ProjectIcon | null {
  const found = drawings().find(drawing => drawing.name === name.toLowerCase().trim());
  return found ? asIcon(found) : null;
}

const stem = (word: string) => word.toLowerCase().replace(/(ings?|ers?|ies|es|s|ed|ion|ions)$/, '');
const words = (text: string) => text.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
// Words that say how a project was built rather than what it is about.
const COMMON = new Set(['the', 'and', 'for', 'with', 'data', 'model', 'project', 'using', 'machine', 'deep', 'learning', 'analysis', 'system', 'based', 'approach', 'from', 'that', 'this', 'python', 'new', 'test', 'app', 'web', 'tool', 'time', 'open', 'card', 'full', 'simple', 'case', 'high', 'low', 'predict', 'our', 'are', 'was', 'into', 'set', 'line', 'key', 'code', 'warning', 'early', 'text', 'user', 'number', 'image', 'object', 'detection', 'spot'].map(stem));

/** Picks by the project's own words, without AI. Best first; always returns something unused. */
export function matchDrawings(project: IconProject, taken: Set<string>, hint = ''): ProjectIcon[] {
  const weights = new Map<string, number>();
  const read = (text: string | null | undefined, weight: number) => {
    for (const word of new Set(words(text ?? '').map(stem))) if (!COMMON.has(word)) weights.set(word, Math.max(weights.get(word) ?? 0, weight));
  };
  read(project.simplifiedDescription, 1); read((project.technologies ?? []).join(' '), 1.5); read(project.category, 2); read(project.title, 5); read(hint, 40);
  let seed = 7;
  for (const char of project.title) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return drawings().filter(drawing => !taken.has(family(drawing.name))).map((drawing, i) => {
    const name = drawing.name.split('-').map(stem);
    let score = 0;
    weights.forEach((weight, word) => {
      if (name[0] === word) score += weight * 2; else if (name.includes(word)) score += weight * 0.8;
      else if (name[0].length > 3 && word.length > name[0].length && (word.startsWith(name[0]) || word.endsWith(name[0]))) score += weight * 1.9; // "wildfire" holds "fire"
      else if (drawing.tags.some(tag => tag.split(/[ -]/).map(stem).includes(word))) score += weight;
    });
    // Ties are settled by the title, so the answer is always the same for the same project.
    return { drawing, score: score - name.length * 0.05 + (((i * 2654435761 + seed) >>> 0) % 1000) / 1e5 };
  }).sort((a, b) => b.score - a.score).map(({ drawing }) => asIcon(drawing));
}
