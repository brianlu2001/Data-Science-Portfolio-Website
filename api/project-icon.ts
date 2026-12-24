import { z } from 'zod';
import { endpoint, requireAuth, rateLimit, HttpError } from '../lib/security.js';
import { parse } from '../lib/validation.js';
import { hasIconModel } from '../lib/icon-ai.js';
import { castIcon, stillOf } from '../lib/icon-cast.js';
export default endpoint(['GET', 'POST'], async (req, res) => {
  // The pictures are as public as the site itself; everything else is for the owner.
  if (req.method === 'GET' && req.query.still !== undefined) {
    const form = parse(z.string().max(120).regex(/^model:[a-z0-9-]+$/), req.query.still);
    const picture = await stillOf(form);
    if (!picture) throw new HttpError(404, 'Picture not found');
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.end(picture);
  }
  await requireAuth(req);
  if (req.method === 'GET') return res.json({ ai: hasIconModel() });
  const data = parse(z.object({ projectId: z.number().int().positive().max(2147483647), another: z.boolean().default(false), hint: z.string().trim().max(200).default('') }), req.body);
  await rateLimit('icons:hour', 40, 3600, res);
  const icon = await castIcon(data.projectId, data);
  if (!icon) throw new HttpError(404, 'Project not found');
  return res.json({ icon });
});
