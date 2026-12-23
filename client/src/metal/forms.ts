import type { Project } from '@shared/schema';

// Order matters: the shader refers to forms by index.
export const SHAPES = ['blob', 'logo', 'mono', 'wave', 'layers', 'lattice', 'chart', 'coins', 'signal', 'network', 'detect'] as const;
export type Shape = (typeof SHAPES)[number];
/** A shape name, or "logo:<file>" for an outline in /public/metal cast as metal. */
export type FormKey = Shape | `logo:${string}`;

/**
 * Brands whose mark is cast in metal. To add one, put a single-colour SVG
 * (one or more <path>s) in public/metal and add a line here.
 */
const BRANDS: Array<[RegExp, string]> = [
  [/coca[\s-]?cola|ccswb/i, 'cocacola'],
  [/spotify/i, 'spotify'],
  [/amazon/i, 'amazon'],
  [/\bnba\b/i, 'nba'],
  [/yelp/i, 'yelp'],
  [/\bitri\b/i, 'itri'],
];

/** Otherwise the form follows the subject. The first match wins. */
const SUBJECTS: Array<[RegExp, Shape]> = [
  [/music|audio|sound|speech|voice/i, 'wave'],
  [/image|vision|object detection|photo|video/i, 'detect'],
  [/compress|signal|sparse|wavelet/i, 'signal'],
  [/financ|risk|credit|fraud|insurance/i, 'coins'],
  [/time series|stock|forecast|price|regression|trend/i, 'chart'],
  [/recommend|matrix|factoriz|collaborative|cluster/i, 'lattice'],
  [/bert|transformer|\bnlp\b|natural language|\bllms?\b|\bgpt\b|\brag\b|text/i, 'layers'],
];

type FormInput = Pick<Project, 'title'> & Partial<Pick<Project, 'category' | 'technologies' | 'imageUrl' | 'projectUrl' | 'simplifiedDescription'>>;

export function formFor(project: FormInput): FormKey {
  // Title first, so a brand mentioned in passing never wins over the subject.
  const brandSources = [project.title, `${project.imageUrl ?? ''} ${project.projectUrl ?? ''}`.replace(/[-_/%]+/g, ' ')];
  for (const text of brandSources) {
    const brand = BRANDS.find(([pattern]) => pattern.test(text));
    if (brand) return `logo:${brand[1]}`;
  }
  for (const text of [project.title, `${project.category ?? ''} ${(project.technologies ?? []).join(' ')}`]) {
    const subject = SUBJECTS.find(([pattern]) => pattern.test(text));
    if (subject) return subject[1];
  }
  const employer = /\bat (ITRI|Yelp|Spotify|Amazon|Coca-Cola)\b/i.exec(project.simplifiedDescription ?? '');
  const brand = employer && BRANDS.find(([pattern]) => pattern.test(employer[1]));
  return brand ? `logo:${brand[1]}` : 'network';
}

export const posterFor = (key: FormKey) => `/metal/posters/${key.replace('logo:', '')}.webp`;
