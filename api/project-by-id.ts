import { endpoint, HttpError } from '../lib/security.js';
import { query, camelRow } from '../lib/database.js';
import { projectId } from '../lib/validation.js';
import { withIcons, type IconProject } from '../lib/icons.js';
export default endpoint(['GET'], async (req, res) => {
  const { rows } = await query('SELECT * FROM projects WHERE id = $1', [projectId(req.query.id)]);
  if (!rows.length) throw new HttpError(404, 'Project not found');
  // The others are only needed to be sure this project's icon is its own.
  const others = await query(`SELECT id,title,category,technologies,image_url,simplified_description,
    CASE WHEN project_url LIKE 'data:%' THEN '' ELSE project_url END AS project_url FROM projects`);
  const [project] = await withIcons([camelRow(rows[0]) as unknown as IconProject], others.rows.map(camelRow) as unknown as IconProject[]);
  return res.json(project);
});
