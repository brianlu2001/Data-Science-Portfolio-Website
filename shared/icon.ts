/** What the site casts in metal for a project. */
export interface ProjectIcon {
  /** A built-in 3D form ("coins"), a file in public/metal ("mark:spotify"), or a stored outline ("cast:rocket"). */
  form: string;
  /** The outline itself, for stored forms. */
  path?: string;
  kind: 'logo' | 'drawing';
}
