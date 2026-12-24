import { z } from 'zod';
import { endpoint, requireAuth, rateLimit, HttpError } from '../lib/security.js';
import { parse } from '../lib/validation.js';
import { castIcon, hasIconModel } from '../lib/icon-cast.js';
export default endpoint(['GET', 'POST'], async (req, res) => {
  await requireAuth(req);
  if (req.method === 'GET') return res.json({ ai: hasIconModel() });
  const data = parse(z.object({ projectId: z.number().int().positive().max(2147483647), another: z.boolean().default(false), hint: z.string().trim().max(200).default('') }), req.body);
  await rateLimit('icons:hour', 120, 3600, res);
  const icon = await castIcon(data.projectId, data);
  if (!icon) throw new HttpError(404, 'Project not found');
  return res.json({ icon });
});
