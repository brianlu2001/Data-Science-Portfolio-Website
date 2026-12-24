import type { ProjectIcon } from '../shared/icon.js';
import { isModel } from '../shared/model.js';
import { REMADE } from './icon-objects.js';
import { query } from './database.js';

/**
 * One rule for every project, old or new: a logo if the project has one, otherwise a drawing
 * of what it does that no other project uses. Only logos may repeat.
 *
 * Projects listed here have a hand-finished form. Everything else is cast once by
 * api/project-icon.ts and remembered in project_icons under the project's title, so a project
 * that is deleted and added again gets the same icon back.
 */
const LOGOS: Array<[RegExp, string]> = [
  [/coca[\s-]?cola|ccswb/i, 'cocacola'], [/booking\.?com/i, 'booking'], [/\bAMPS\b/, 'amps'], [/\bqrious/i, 'qrious'],
  [/sound[\s-]?ethics/i, 'soundethics'], [/spotify/i, 'spotify'], [/amazon/i, 'amazon'], [/\bnba\b/i, 'nba'], [/yelp/i, 'yelp'], [/\bitri\b/i, 'itri'],
];
const DRAWN: Array<[RegExp, string]> = [
  [/hospital bed/i, 'mark:bed'], [/food waste/i, 'mark:fridge'], [/book review analysis with bert/i, 'layers'],
  [/machine learning in financial risk management/i, 'coins'], [/compressed sensing/i, 'signal'], [/time series spx/i, 'chart'],
];

export interface IconProject {
  id: number; title: string; category?: string | null; technologies?: string[] | null;
  imageUrl?: string | null; projectUrl?: string | null; simplifiedDescription?: string | null; fullDescription?: string | null;
}
export interface StoredIcon { key: string; project_id: number | null; form: string; path: string | null; kind: 'logo' | 'drawing'; tried: string[]; model?: string | null; version?: string | null }

/** The project's identity: its title, ignoring case, spacing, accents and punctuation. */
export const iconKey = (title: string) => title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 255);

export function finishedIcon(project: IconProject): ProjectIcon | null {
  // Title first, so a brand mentioned in passing never wins over the subject.
  const links = [project.imageUrl, project.projectUrl].filter(url => url && !url.startsWith('data:')).join(' ').replace(/[-_/%]+/g, ' ');
  const partner = /\b(?:at|for|[Ss]ponsored by|[Pp]artnered with) ((?:[A-Z][\w.&-]*\s?){1,3})/g;
  const partners = [...(project.simplifiedDescription ?? '').matchAll(partner)].map(match => match[1]).join(' ');
  for (const text of [project.title, links, partners]) {
    const logo = LOGOS.find(([pattern]) => pattern.test(text));
    if (logo) return { form: `mark:${logo[1]}`, kind: 'logo' };
  }
  const drawn = DRAWN.find(([pattern]) => pattern.test(project.title));
  return drawn ? { form: drawn[1], kind: 'drawing' } : null;
}

/** Drawings of the same thing count as the same icon: "chart-bar" and "chart-line" never appear together. */
export const family = (form: string) => form.replace(/^(cast|mark|model):/, '').split('-')[0];

export const STORED = 'SELECT key,project_id,form,path,kind,tried,model,left(md5(model),8) AS version FROM project_icons';
/** What the browser needs to show a stored icon. */
export function shown(own: Pick<StoredIcon, 'form' | 'kind' | 'path' | 'model' | 'version'>): ProjectIcon {
  if (REMADE[own.form]) return REMADE[own.form];
  const icon: ProjectIcon = { form: own.form, kind: own.kind, ...(own.path ? { path: own.path } : {}) };
  if (own.model) try {
    const model: unknown = JSON.parse(own.model);
    if (isModel(model)) { icon.model = model; icon.still = `/api/project-icon?still=${encodeURIComponent(own.form)}&v=${own.version}`; }
  } catch { /* shown as a drop of metal */ }
  return icon;
}

let tableMissing = 0;
export async function storedIcons(): Promise<StoredIcon[]> {
  // The table is created the first time an icon is cast. Until then, ask again only every few seconds.
  if (Date.now() - tableMissing < 5_000) return [];
  try { return (await query(STORED)).rows as StoredIcon[]; }
  catch (error) {
    // A table from before 3D objects gains its new columns the next time an icon is cast.
    if ((error as { code?: string }).code === '42703') return (await query('SELECT key,project_id,form,path,kind,tried FROM project_icons')).rows as StoredIcon[];
    tableMissing = Date.now(); return [];
  }
}
export async function createIconTable() {
  await query(`CREATE TABLE IF NOT EXISTS project_icons (
    key varchar(255) PRIMARY KEY, project_id integer, form varchar(120) NOT NULL, path text,
    kind varchar(20) NOT NULL, tried text[] NOT NULL DEFAULT '{}', created_at timestamp NOT NULL DEFAULT NOW())`);
  await query('ALTER TABLE project_icons ADD COLUMN IF NOT EXISTS model text, ADD COLUMN IF NOT EXISTS still text');
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS project_icons_one_family ON project_icons ((split_part(regexp_replace(form, '^(cast|mark|model):', ''), '-', 1))) WHERE kind = 'drawing'`);
  tableMissing = 0;
}

export const storedFor = (project: IconProject, stored: StoredIcon[]) =>
  stored.find(icon => icon.project_id === project.id) ?? stored.find(icon => icon.key === iconKey(project.title));

/** Families in use, including those kept for deleted projects that may come back. */
export function takenFamilies(projects: IconProject[], stored: StoredIcon[], except?: IconProject) {
  const own = except && storedFor(except, stored);
  const taken = new Set(DRAWN.filter(([, form]) => form !== own?.form).map(([, form]) => family(form))); // a project may remake its own subject
  for (const icon of stored) if (icon.kind === 'drawing' && icon !== own) taken.add(family(icon.form));
  return taken;
}

/** Adds an icon to every project. Never fails and never repeats a drawing, even before anything is cast. */
export async function withIcons<T extends IconProject>(projects: T[], everyone: IconProject[] = projects): Promise<(T & { icon: ProjectIcon; iconPending?: boolean })[]> {
  const stored = await storedIcons(), chosen = new Map<number, ProjectIcon & { pending?: boolean }>();
  const waiting: IconProject[] = [], used = new Set<string>();
  for (const project of [...everyone].sort((a, b) => a.id - b.id)) {
    const own = storedFor(project, stored);
    const finished = own ? null : finishedIcon(project), icon = own ? shown(own) : finished && (REMADE[finished.form] ?? finished);
    // Two projects can share a title; only the first keeps the drawing.
    if (icon && (icon.kind === 'logo' || !used.has(icon.form))) { chosen.set(project.id, icon); if (icon.kind === 'drawing') used.add(icon.form); }
    else waiting.push(project);
  }
  if (waiting.length) {
    const { matchDrawings } = await import('./icon-search.js');
    const taken = takenFamilies(everyone, stored);
    used.forEach(form => taken.add(family(form)));
    for (const project of waiting) {
      const [drawing] = matchDrawings(project, taken);
      taken.add(family(drawing.form));
      chosen.set(project.id, { ...drawing, pending: true });
    }
  }
  return projects.map(project => {
    const { pending, ...icon } = chosen.get(project.id) ?? { form: 'blob', kind: 'drawing' as const };
    return { ...project, icon, ...(pending ? { iconPending: true } : {}) };
  });
}
