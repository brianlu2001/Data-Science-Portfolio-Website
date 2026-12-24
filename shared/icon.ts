import type { IconModel } from './model.js';

/** What the site casts in metal for a project. */
export interface ProjectIcon {
  /** A built-in 3D form ("coins"), a file in public/metal ("mark:spotify"), a stored outline ("cast:rocket"), or a 3D object ("model:turbine-wind-turbine"). */
  form: string;
  /** The outline itself, for stored forms. */
  path?: string;
  /** The solids a 3D object is built from, and its prepared still picture. */
  model?: IconModel;
  still?: string;
  kind: 'logo' | 'drawing';
}
