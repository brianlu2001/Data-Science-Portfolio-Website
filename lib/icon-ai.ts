import OpenAI from 'openai';
import type { Sharp } from 'sharp';

export type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'low' | 'high' } };
export interface Question { name: string; schema: Record<string, unknown>; /** How hard to think. Left out for quick questions. */ effort?: 'low' | 'medium' | 'high'; deadline?: number }
export type IconModel = (system: string, parts: Part[], question: Question) => Promise<unknown>;
let localModel: IconModel | undefined;
export function useLocalIconModel(model?: IconModel) {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) throw new Error('Local model forbidden');
  localModel = model;
}
export const hasIconModel = () => !!localModel || !!process.env.OPENAI_API_KEY;
export const usage: { model: string; input: number; output: number; ms: number; name: string }[] = [];

export const ask: IconModel = async (system, parts, question) => {
  if (localModel) return localModel(system, parts, question);
  const { name, schema, effort, deadline } = question, thinking = !!effort;
  const left = deadline ? deadline - Date.now() : 20_000;
  if (left < 5_000) throw new Error('Out of time');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: thinking ? Math.min(left, 150_000) : 20_000, maxRetries: thinking ? 0 : 1 });
  const models = (thinking ? [process.env.ICON_3D_MODEL, 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-5.4'] : [process.env.ICON_MODEL, 'gpt-4.1-mini', 'gpt-4o-mini']).filter((model): model is string => !!model);
  for (const [i, model] of models.entries()) try {
    const start = Date.now();
    const result = await client.chat.completions.create({
      model, messages: [{ role: 'system', content: system }, { role: 'user', content: parts }],
      ...(thinking ? { reasoning_effort: effort, max_completion_tokens: 24_000 } : { max_completion_tokens: 500 }),
      response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
    });
    if (!process.env.VERCEL) usage.push({ model, name, input: result.usage?.prompt_tokens ?? 0, output: result.usage?.completion_tokens ?? 0, ms: Date.now() - start });
    return JSON.parse(result.choices[0]?.message.content ?? '');
  } catch (error) {
    // A key may not have access to every model; anything else is a real failure.
    if (!(error instanceof OpenAI.APIError && [403, 404].includes(error.status ?? 0)) || i === models.length - 1) throw error;
  }
};
export const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export const strings = { type: 'array', items: { type: 'string' } };
export const imagePart = (png: Buffer, detail: 'low' | 'high'): Part => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${png.toString('base64')}`, detail } });
export const asPart = async (image: Sharp, detail: 'low' | 'high') => imagePart(await image.png().toBuffer(), detail);
