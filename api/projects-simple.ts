import { endpoint, requireAuth } from '../lib/security.js';
import { query, transaction, camelRow } from '../lib/database.js';
import { parse, projectSchema } from '../lib/validation.js';
import { withIcons, type IconProject } from '../lib/icons.js';
// Visitors only need what the home page shows. Full texts and reports stored inside the database stay out of it.
const CARD = `id,title,simplified_description,'' AS full_description,technologies,category,image_url,github_url,status,sort_order,
  CASE WHEN project_url LIKE 'data:%' THEN '' ELSE project_url END AS project_url,created_at,updated_at`;
export default endpoint(['GET', 'POST'], async (req, res) => {
  if (req.method === 'GET') {
    const { rows } = await query(`SELECT ${req.query.view === 'card' ? CARD : '*'} FROM projects ORDER BY sort_order ASC`);
    return res.json(await withIcons(rows.map(camelRow) as unknown as IconProject[]));
  }
  await requireAuth(req);
  const p = parse(projectSchema, req.body);
  const row = await transaction(async client => {
    await client.query('UPDATE projects SET sort_order = sort_order + 1');
    const { rows } = await client.query(`INSERT INTO projects
      (title, simplified_description, full_description, technologies, category, image_url, project_url, github_url, status, sort_order)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0) RETURNING *`,
      [p.title,p.simplifiedDescription,p.fullDescription,p.technologies,p.category ?? null,p.imageUrl ?? null,p.projectUrl ?? null,p.githubUrl ?? '',p.status]);
    return rows[0];
  });
  return res.status(201).json(camelRow(row));
});
