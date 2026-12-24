import type { Project } from '@shared/schema';
import { isModel, type IconModel } from '@shared/model';

// Order matters: the shader refers to forms by index.
export const SHAPES = ['blob', 'logo', 'mono', 'wave', 'layers', 'lattice', 'chart', 'coins', 'signal', 'network', 'detect', 'model'] as const;
export type Shape = (typeof SHAPES)[number];
/** A built-in shape, "mark:<file>" for an outline in public/metal, "cast:<name>" for one stored with its project, or "model:<name>" for a 3D object. */
export type FormKey = Shape | `mark:${string}` | `cast:${string}` | `model:${string}`;

const outlines = new Map<string, string>();
const models = new Map<string, { model: IconModel; still?: string }>();
/** True once the page has a 3D object to show, so the longer program is compiled straight away. */
export const hasModels = () => models.size > 0;
export const modelOf = (key: FormKey) => models.get(key);
export const isModelled = (key: FormKey) => key.startsWith('model:');
export const outlineOf = (key: FormKey) => outlines.get(key);

/** The server decides which icon a project has (lib/icons.ts); this turns it into something the metal can take. */
export function formFor({ icon }: Pick<Project, 'icon'>): FormKey {
  if (!icon) return 'blob';
  if (icon.form.startsWith('model:')) {
    if (!isModel(icon.model)) return 'blob';
    const key = `${icon.form}~${icon.still?.split('v=')[1] ?? ''}` as FormKey;
    if (!models.has(key)) models.set(key, { model: icon.model, still: icon.still });
    return key;
  }
  if (icon.form.startsWith('cast:')) {
    if (!icon.path) return 'blob';
    // The same name with another outline must not reuse the old metal.
    const known = outlines.get(icon.form), key = known === undefined || known === icon.path ? icon.form : `${icon.form}~${icon.path.length}`;
    outlines.set(key, icon.path);
    return key as FormKey;
  }
  return icon.form.startsWith('mark:') || (SHAPES as readonly string[]).includes(icon.form) ? icon.form as FormKey : 'blob';
}

export const isOutline = (key: FormKey) => key.startsWith('mark:') || key.startsWith('cast:');
export const posterFor = (key: FormKey) => models.get(key)?.still ?? `/metal/posters/${key.replace('mark:', '')}.webp`;
