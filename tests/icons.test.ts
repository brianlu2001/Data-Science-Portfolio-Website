import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { localDatabase } from '../scripts/local-database.js';
import { useLocalDatabase } from '../lib/database.js';
import { castIcon, download, stillOf } from '../lib/icon-cast.js';
import { useLocalIconModel, type IconModel } from '../lib/icon-ai.js';
import { family, iconKey, withIcons, type IconProject } from '../lib/icons.js';
import { EXAMPLE, toModel } from '../lib/icon-designer.js';
import { bake, compile, distance, isModel, reach, MAX_PARTS } from '../shared/model.js';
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
  { brand: '', otherNames: [], wellKnown: false, logoInPicture: false, drawings: [], objects: [], ...brief };

test('existing projects keep their hand-finished icons and only logos repeat', async () => {
  for (const title of ['Promotion Lift Prediction for Coca-Cola Suggested Order', 'Tax Rules for Booking.com', 'AMPS: Agentic Marketplace', 'Predicting Spotify Hits', 'Predicting Spotify Hits: A Multimodal Approach', 'Hospital Bed Allocation: A Robust Optimization Approach', 'Tackling Food Waste with Image-based Object Detection']) await add(title);
  await add('Behavioral Fraud Modeling', 'Sponsored by Qrious Insight, this project finds fraud.');
  assert.deepEqual((await all()).map(p => p.icon.form), ['mark:cocacola', 'mark:booking', 'mark:amps', 'mark:spotify', 'mark:spotify', 'model:bed-hospital-bed', 'model:fridge-open-fridge', 'mark:qrious']);
  assert.ok((await all()).filter(p => p.icon.form.startsWith('model:')).every(p => isModel(p.icon.model) && p.icon.still));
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
// Answers like the real designer: a brief, a design, a stranger's opinion, and whether that opinion matches.
const designer = (objects: string[], { recognised = true, craft = 9, design = EXAMPLE as unknown, log = [] as string[] } = {}): IconModel => async (_system, parts, { name }) => {
  log.push(name);
  if (name === 'design') return design;
  if (name === 'first_look') return { firstImpression: 'thing', otherGuesses: [], craft, faults: [] };
  if (name === 'same_thing') return { match: recognised };
  return { brand: '', otherNames: [], wellKnown: false, logoInPicture: false, drawings: ['anchor'], objects: objects.map(object => ({ object, noun: object.split(' ').pop(), look: '' })) };
};
test('a new project gets a 3D object that is reviewed, refined, kept with a still picture and remembered', async () => {
  const log: string[] = [];
  useLocalIconModel(designer(['wind turbine'], { log }));
  const id = await add('Wind Farm Output'), icon = (await castIcon(id))!;
  assert.equal(icon.form, 'model:turbine-wind-turbine'); assert.ok(isModel(icon.model));
  assert.deepEqual(log, ['icon_brief', 'design', 'first_look', 'same_thing', 'design', 'first_look', 'same_thing']);
  assert.equal((await sharp((await stillOf(icon.form))!).metadata()).format, 'webp');
  assert.deepEqual((await all())[0].icon, icon);
  await database.pool.query('DELETE FROM projects WHERE id=$1', [id]);
  // Another project may not take the object while its owner is away, not even in another version.
  useLocalIconModel(designer(['steam turbine', 'lighthouse']));
  assert.equal((await castIcon(await add('Power Plants')))!.form, 'model:lighthouse-lighthouse');
  assert.deepEqual(await castIcon(await add('wind farm OUTPUT')), icon);
});
test('an object nobody recognises, a poor one or a broken one gives way to the drawings', async () => {
  for (const [i, options] of [{ recognised: false }, { craft: 3 }, { design: { parts: 'alert(1)' } }].entries()) {
    useLocalIconModel(designer(['lamp'], options));
    const icon = (await castIcon(await add(`Study ${i}`)))!;
    assert.ok(icon.form.startsWith('cast:') && icon.path && !icon.model, icon.form);
  }
});
test('"try another" designs a different object, and the bed project may have a bed of its own', async () => {
  useLocalIconModel(designer(['lamp', 'kettle']));
  const id = await add('Evening Study');
  assert.equal((await castIcon(id))!.form, 'model:lamp-lamp');
  assert.equal((await castIcon(id, { another: true }))!.form, 'model:kettle-kettle');
  const bed = await add('Hospital Bed Allocation: A Robust Optimization Approach');
  useLocalIconModel(designer(['hospital bed']));
  const before = (await castIcon(bed))!;
  assert.ok(before.still?.startsWith('/metal/')); assert.deepEqual((await all()).find(p => p.id === bed)!.icon, before);
  assert.ok((await castIcon(bed, { hint: 'a newer bed' }))!.still?.startsWith('/api/project-icon?still='));
});
test('icons stored before 3D objects existed still show and can be replaced', async () => {
  const id = await add('Old Icon');
  await database.pool.query("CREATE TABLE project_icons (key varchar(255) PRIMARY KEY, project_id integer, form varchar(120) NOT NULL, path text, kind varchar(20) NOT NULL, tried text[] NOT NULL DEFAULT '{}', created_at timestamp NOT NULL DEFAULT NOW())");
  await database.pool.query("INSERT INTO project_icons(key,project_id,form,path,kind) VALUES('old icon',$1,'cast:anchor','M0 0L9 0L9 9z','drawing')", [id]);
  assert.equal((await all())[0].icon.form, 'cast:anchor');
  useLocalIconModel(designer(['kettle']));
  assert.equal((await castIcon(id, { another: true }))!.form, 'model:kettle-kettle');
});
test('shape data is only ever numbers and known words, within limits', () => {
  const part = EXAMPLE.parts[0];
  const wild = toModel({ ...EXAMPLE, parts: [{ ...part, size: [1e9, -4, 0], turn: [1e7, 0, 0], round: 50, soft: -3, script: 'x' }] })!.model;
  assert.ok(isModel(wild)); assert.ok(!('script' in wild.parts[0]) && !('part' in wild.parts[0]));
  for (const parts of [[], Array(MAX_PARTS + 1).fill(part), [{ ...part, shape: 'mesh' }], [{ ...part, at: [0, 0] }], [{ ...part, at: [0, 0, NaN] }], [{ ...part, cut: true }]]) assert.equal(toModel({ ...EXAMPLE, parts }), null);
  assert.equal(isModel({ ...wild, parts: [{ ...wild.parts[0], shape: 'x' }] }), false);
});
test('the quick tables the browser uses agree with the real object', () => {
  const { model } = toModel(EXAMPLE)!, rows = compile(model), size = 48, near = reach(rows, size), field = bake(rows, 72), cell = 2.6 / size, stride = 20;
  assert.ok(field.every(Number.isFinite));
  let checked = 0;
  for (let i = 0; i < 60000; i++) {
    const at = [0, 1, 2].map(k => ((i * [0.754877, 0.569840, 0.327981][k]) % 1) * 2.6 - 1.3), real = distance(rows, at[0], at[1], at[2]);
    if (Math.abs(real) > 0.02) continue;
    const [x, y, z] = at.map(v => Math.floor((v + 1.3) / cell)), mask = near[(z * size + y) * size + x];
    const few = [rows.slice(0, stride)];
    for (let p = 1; p * stride < rows.length; p++) if (mask >>> p & 1) few.push(rows.slice(p * stride, (p + 1) * stride));
    const short = new Float32Array(few.length * stride); few.forEach((row, k) => short.set(row, k * stride));
    assert.ok(Math.abs(distance(short, at[0], at[1], at[2]) - real) < 1e-5); checked++;
  }
  assert.ok(checked > 200);
});
test('pictures are never fetched from private or non-https addresses', async () => {
  for (const url of ['http://example.com/a.png', 'https://127.0.0.1/a.png', 'https://10.0.0.8/a.png', 'https://169.254.169.254/latest', 'https://[::1]/a.png', 'https://[fd00::1]/a.png', 'https://user:pw@example.com/a.png', 'https://example.com:8443/a.png']) assert.equal(await download(url), null, url);
});
