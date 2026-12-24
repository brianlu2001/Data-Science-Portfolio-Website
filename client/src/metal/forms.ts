import type { Project } from '@shared/schema';

// Order matters: the shader refers to forms by index.
export const SHAPES = ['blob', 'logo', 'mono', 'wave', 'layers', 'lattice', 'chart', 'coins', 'signal', 'network', 'detect'] as const;
export type Shape = (typeof SHAPES)[number];
/** A built-in shape, "mark:<file>" for an outline in public/metal, or "cast:<name>" for one stored with its project. */
export type FormKey = Shape | `mark:${string}` | `cast:${string}`;

const outlines = new Map<string, string>();
export const outlineOf = (key: FormKey) => outlines.get(key);

/** The server decides which icon a project has (lib/icons.ts); this turns it into something the metal can take. */
export function formFor({ icon }: Pick<Project, 'icon'>): FormKey {
  if (!icon) return 'blob';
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
export const posterFor = (key: FormKey) => `/metal/posters/${key.replace('mark:', '')}.webp`;
