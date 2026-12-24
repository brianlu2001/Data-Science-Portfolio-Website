import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { localDatabase } from '../scripts/local-database.js';
import { useLocalDatabase } from '../lib/database.js';
import { castIcon, download, useLocalIconModel, type IconModel } from '../lib/icon-cast.js';
import { family, iconKey, withIcons, type IconProject } from '../lib/icons.js';
import { findMarks, safePath } from '../lib/trace.js';

process.env.NODE_ENV = 'test';
delete process.env.VERCEL; delete process.env.OPENAI_API_KEY;
const database = await localDatabase();
useLocalDatabase(database.pool);
const picture = '.local/uploads/icon-test.png';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#fff"/>
  <path d="M120 380L220 120L320 380L270 380L220 250L170 380z" fill="#1a55dd"/><rect x="430" y="220" width="22" height="80" fill="#222"/><rect x="480" y="220" width="22" height="80" fill="#222"/><rect x="530" y="220" width="22" height="80" fill="#222"/></svg>`;
before(async () => { await mkdir('.local/uploads', { recursive: true }); await writeFile(picture, await sharp(Buffer.from(svg)).png().toBuffer()); });
after(async () => { await rm(picture, { force: true }); await database.db.close(); });
beforeEach(async () => { useLocalIconModel(undefined); await database.pool.query('DELETE FROM projects'); await database.pool.query('DROP TABLE IF EXISTS project_icons'); });

const add = async (title: string, text = '', extra: { technologies?: string[]; image?: string; category?: string } = {}) => (await database.pool.query(
  'INSERT INTO projects(title,simplified_description,technologies,image_url,category) VALUES($1,$2,$3,$4,$5) RETURNING id', [title, text, extra.technologies ?? [], extra.image ?? null, extra.category ?? null])).rows[0].id as number;
const all = async () => withIcons((await database.pool.query('SELECT id,title,simplified_description AS "simplifiedDescription",technologies,image_url AS "imageUrl",category FROM projects')).rows as IconProject[]);
const model = (brief: object, choice = 1): IconModel => async (_system, _parts, { name }) => name === 'logo_choice' ? { choice } :
  { brand: '', otherNames: [], wellKnown: false, logoInPicture: false, drawings: [], ...brief };

test('existing projects keep their hand-finished icons and only logos repeat', async () => {
  for (const title of ['Promotion Lift Prediction for Coca-Cola Suggested Order', 'Tax Rules for Booking.com', 'AMPS: Agentic Marketplace', 'Predicting Spotify Hits', 'Predicting Spotify Hits: A Multimodal Approach', 'Hospital Bed Allocation: A Robust Optimization Approach', 'Tackling Food Waste with Image-based Object Detection']) await add(title);
  await add('Behavioral Fraud Modeling', 'Sponsored by Qrious Insight, this project finds fraud.');
  assert.deepEqual((await all()).map(p => p.icon.form), ['mark:cocacola', 'mark:booking', 'mark:amps', 'mark:spotify', 'mark:spotify', 'mark:bed', 'mark:fridge', 'mark:qrious']);
});
test('forty similar projects never share a drawing, before or after casting', async () => {
  const ids: number[] = [];
  for (let i = 0; i < 40; i++) ids.push(await add(`Weather forecast study ${i}`, 'Forecasting rain and storms'));
  const early = (await all()).map(p => family(p.icon.form));
  assert.equal(new Set(early).size, 40);
  await Promise.all(ids.slice(0, 6).map(id => castIcon(id)));
  for (const id of ids.slice(6)) await castIcon(id);
  const cast = await all();
  assert.equal(new Set(cast.map(p => family(p.icon.form))).size, 40);
  assert.ok(cast.every(p => !p.iconPending && (!p.icon.path || safePath(p.icon.path))));
});
test('a deleted project gets the same icon when it is added again, and nobody takes it meanwhile', async () => {
  const id = await add('Rocket Landing Simulator', 'Landing rockets with control theory');
  const first = await castIcon(id);
  await database.pool.query('DELETE FROM projects WHERE id=$1', [id]);
  const other = await castIcon(await add('Rocket Engine Test', 'More rockets'));
  assert.notEqual(family(other!.form), family(first!.form));
  const again = await add('  rocket landing — simulator ');
  assert.deepEqual((await all()).find(p => p.id === again)!.icon, first);
  assert.deepEqual(await castIcon(again), first);
  assert.equal(iconKey('Café: Étude!'), 'cafe etude');
});
test('"try another" changes the icon and does not go back to earlier ones', async () => {
  const id = await add('Coffee Shop Demand', 'How much coffee will be sold');
  const seen = new Set([(await castIcon(id))!.form]);
  for (let i = 0; i < 5; i++) seen.add((await castIcon(id, { another: true }))!.form);
  assert.equal(seen.size, 6);
  assert.equal(family((await castIcon(id, { hint: 'a rocket' }))!.form), 'rocket');
});
test('known brands use their logo; tools in the stack do not count', async () => {
  assert.equal((await castIcon(await add('Trip Planner for Airbnb')))!.kind, 'logo');
  assert.equal((await castIcon(await add('Airbnb Price Study')))!.form, 'cast:logo-airbnb');
  assert.equal((await castIcon(await add('Learning with PyTorch', 'Built with Docker', { technologies: ['PyTorch', 'Docker'] })))!.kind, 'drawing');
});
test('a startup logo is cut out of the uploaded picture and shared by its projects', async () => {
  useLocalIconModel(model({ brand: 'Aplex', logoInPicture: true }));
  const image = '/local-files/icon-test.png';
  const icon = await castIcon(await add('Aplex Platform', '', { image }));
  assert.equal(icon!.form, 'cast:logo-aplex'); assert.equal(icon!.kind, 'logo');
  assert.deepEqual(await castIcon(await add('Aplex Mobile')), icon);
  const { marks, flat } = await findMarks(await sharp(Buffer.from(svg)).png().toBuffer());
  assert.ok(flat && marks.length > 1);
});
test('model answers are checked: unknown or taken drawings are skipped, failures fall back', async () => {
  useLocalIconModel(model({ drawings: ['not-a-drawing', 'rocket', 'anchor'] }));
  assert.equal((await castIcon(await add('One')))!.form, 'cast:rocket');
  assert.equal((await castIcon(await add('Two')))!.form, 'cast:anchor');
  useLocalIconModel(async () => { throw new Error('offline'); });
  assert.equal((await castIcon(await add('Butterfly Counting', 'Counting butterflies')))!.form, 'cast:butterfly');
});
test('pictures are never fetched from private or non-https addresses', async () => {
  for (const url of ['http://example.com/a.png', 'https://127.0.0.1/a.png', 'https://10.0.0.8/a.png', 'https://169.254.169.254/latest', 'https://[::1]/a.png', 'https://[fd00::1]/a.png', 'https://user:pw@example.com/a.png', 'https://example.com:8443/a.png']) assert.equal(await download(url), null, url);
});
