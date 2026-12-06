import { GoogleGenAI, ThinkingLevel } from '@google/genai'
import { z } from 'zod'

let client: GoogleGenAI | null = null
export function ai() {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Add it to .env.local (local) or the Vercel project settings.')
  client ??= new GoogleGenAI({ apiKey })
  return client
}
export const FAST = () => process.env.GEMINI_MODEL_FAST || 'gemini-3.8-flash'
export const SMART = () => process.env.GEMINI_MODEL_SMART || 'gemini-3.8-flash'

async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try { return await fn() } catch (e) {
      last = e
      const msg = String((e as Error)?.message || e)
      if (!/429|500|503|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|fetch failed/i.test(msg)) throw e
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i))
    }
  }
  throw last
}

/** Grounded web research. Returns the model's text plus the URLs Google Search used. */
export async function grounded(prompt: string) {
  const r = await retry(() => ai().models.generateContent({ model: FAST(), contents: prompt, config: { tools: [{ googleSearch: {} }], temperature: 0.2, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } }))
  const chunks = r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []
  const urls = chunks.map((c) => ({ uri: c.web?.uri ?? '', title: c.web?.title ?? '' })).filter((u) => u.uri)
  return { text: r.text ?? '', urls }
}

/** Structured output validated with zod. */
export async function structured<T extends z.ZodType>(schema: T, prompt: string, model = SMART(), think: ThinkingLevel = ThinkingLevel.LOW): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(schema, { target: 'draft-7' })
  const r = await retry(() => ai().models.generateContent({
    model, contents: prompt,
    config: { responseMimeType: 'application/json', responseJsonSchema: jsonSchema, temperature: 0.2, thinkingConfig: { thinkingLevel: think } },
  }))
  return schema.parse(JSON.parse(r.text ?? '{}'))
}

/** Pull the first JSON object out of free text (grounded calls cannot use a response schema). */
export function firstJson(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fence ? fence[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try { return JSON.parse(raw) } catch { return null }
}
