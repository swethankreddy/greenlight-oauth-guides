import { promises as fs } from 'fs'
import path from 'path'
import { z } from 'zod'
import { structured, SMART } from './gemini'
import { allItems, kindOf } from './evidence'
import type { Guide } from './schema'

/**
 * Setup kit: the things a developer pastes into a provider's developer portal, drafted from a guide.
 * It adds no new facts. It reshapes what the guide already says into ready-to-use values, and code
 * checks every scope against the guide's own text, so a scope the guide never mentions is flagged.
 */
export const KitDraft = z.object({
  portal_fields: z.array(z.object({
    field: z.string().describe('Field name as the developer portal shows it, e.g. "App name", "Redirect URL", "Privacy policy URL"'),
    value: z.string().describe('Value to paste. Use {{PLACEHOLDERS}} like {{YOUR_APP_NAME}}, {{YOUR_DOMAIN}}, {{SUPPORT_EMAIL}} for anything only the developer knows. Never invent real URLs or emails.'),
    note: z.string().describe('Short tip, e.g. "must be HTTPS", "must match exactly". Empty if none.'),
  })),
  redirect_uris: z.array(z.string()).describe('Redirect/callback URIs to register, with {{YOUR_DOMAIN}} placeholders. Include a localhost one only if the guide says local redirects are allowed.'),
  scopes: z.array(z.object({
    scope: z.string().describe('Exact scope or permission string as written in the guide'),
    purpose: z.string().describe('What the agent uses it for, in one line'),
    justification: z.string().describe('Draft text for the provider\'s review form or consent screen explaining why this scope is needed (2–3 sentences, concrete, no marketing)'),
  })).describe('The MINIMUM scopes for the guide\'s headline tier, taken from the guide\'s tiers/steps. Do not add scopes the guide does not name.'),
  review_answers: z.array(z.object({ question: z.string(), draft: z.string() })).describe('Draft answers to questions the provider\'s review asks, ONLY if the guide says a review/verification is required. Empty otherwise.'),
  demo_video_script: z.array(z.string()).describe('Shot list for a review demo video, ONLY if the guide says one is required. Empty otherwise.'),
  privacy_checklist: z.array(z.string()).describe('What the privacy policy / terms must cover, based on the guide\'s requirements'),
  env: z.array(z.object({ name: z.string(), note: z.string() })).describe('Environment variable names the developer will need, e.g. NOTION_CLIENT_ID. Names only, never values.'),
  caveats: z.array(z.string()).describe('Things in this kit that rest on uncertain statements in the guide, and what to double-check'),
})
export type KitDraft = z.infer<typeof KitDraft>
export type Kit = Omit<KitDraft, 'scopes'> & {
  slug: string
  generated_at: string
  model: string
  guide_generated_at: string
  scopes: (KitDraft['scopes'][number] & { in_guide: boolean; warning?: string })[]
}

const RISK = /(instead of|avoid|reject|rejection|blocker|block(s|ed)? (your|the) (review|approval)|over-?broad|too broad|broader than|security assessment|restricted scope|minimi[sz]e|least privilege|unnecessary)/i

/** If the guide's own gotchas/blockers mention this scope next to a warning, return that statement. */
export function scopeWarning(scope: string, g: Guide): string | undefined {
  const s = scope.toLowerCase().replace(/`/g, '').trim()
  for (const it of [...g.blockers, ...g.nuances]) {
    const text = `${it.text} ${'fix' in it ? (it as { fix: string }).fix : ''}`
    if (text.toLowerCase().replace(/`/g, '').includes(s) && RISK.test(text)) return it.text
  }
}

/** True if the scope string appears in the guide's own statements (case-insensitive, ignoring backticks). */
export function scopeInGuide(scope: string, g: Guide): boolean {
  const corpus = JSON.stringify([g.tiers, g.steps, g.requirements, g.nuances, g.blockers, g.agent_can]).toLowerCase().replace(/`/g, '')
  const s = scope.toLowerCase().replace(/`/g, '').trim()
  return s.length > 1 && corpus.includes(s)
}

export async function draftKit(g: Guide): Promise<Kit> {
  const statements = allItems(g).map(({ where, item }) => `- [${kindOf(item, g)}] (${where}) ${'title' in item ? (item as { title: string }).title + ': ' : ''}${item.text}`).join('\n')
  const tiers = (g.tiers ?? []).map((t) => `- ${t.use_case} | scopes: ${t.scopes} | access: ${t.access} [${kindOf(t, g)}]`).join('\n')
  const prompt = `You prepare a SETUP KIT for a developer about to register an OAuth app with ${g.company || g.app_name} for ${g.app_name}, so their AI agent's users can connect accounts. The kit is what they paste into the developer portal and review forms.

Use ONLY the guide below. Do not add facts, scopes, fields or requirements it does not contain. Where the guide is silent, leave the field out or use a {{PLACEHOLDER}}. Statements marked [uncertain] may be wrong: if the kit relies on one, add a caveat.

GUIDE: ${g.app_name} (${g.company}) · difficulty ${g.difficulty}/5 · ${g.band}
Headline tier (what the agent needs): ${g.headline_tier}
Developer portal: ${g.developer_portal_url}
Next step: ${g.next_step}

ACCESS TIERS:
${tiers || '(none listed)'}

STATEMENTS (label in brackets):
${statements}

Rules:
- scopes: the MINIMUM set for the headline tier, copied exactly as the guide writes them. If the guide lists a broad scope next to narrower ones (e.g. full mailbox access vs read/modify), or warns that a scope triggers extra review or rejection, leave the broad one out unless the narrower ones cannot do the job, and say why in a caveat.
- portal_fields notes: only facts the guide states (e.g. "must be HTTPS" only if the guide says so). Otherwise leave the note empty.
- review_answers: real draft answers (scope justification, data use and retention, who can access the data, how users revoke access) built from the guide. Skip questions whose answer would only be a placeholder.
- review_answers and demo_video_script: only if the guide says review/verification/a demo video is required for the headline tier; otherwise empty arrays.
- Placeholders in double braces: {{YOUR_APP_NAME}}, {{YOUR_DOMAIN}}, {{SUPPORT_EMAIL}}, {{PRIVACY_POLICY_URL}}, {{TERMS_URL}}, {{LOGO_URL}}. Never invent real values.
- env: names only, prefixed with the app, e.g. ${g.slug.toUpperCase().replace(/-/g, '_')}_CLIENT_ID.
- Plain, concrete, short.`
  const d = await structured(KitDraft, prompt, SMART())
  const onlyPlaceholder = (t: string) => t.replace(/\{\{[^}]+\}\}/g, '').replace(/[\s.,:;-]/g, '').length < 25
  return {
    ...d,
    scopes: d.scopes.map((s) => ({ ...s, in_guide: scopeInGuide(s.scope, g), warning: scopeWarning(s.scope, g) })),
    review_answers: d.review_answers.filter((r) => !onlyPlaceholder(r.draft)),
    demo_video_script: d.demo_video_script.map((x) => x.replace(/^\s*\d+[.)]\s*/, '')),
    slug: g.slug, generated_at: new Date().toISOString(), model: SMART(), guide_generated_at: g.generated_at,
  }
}

export function kitMarkdown(k: Kit, g: Guide): string {
  const L: string[] = [`# ${g.app_name} OAuth setup kit`, '', `> Drafted from the Greenlight guide (${g.generated_at.slice(0, 10)}). Replace every {{PLACEHOLDER}}. Scopes marked ⚠ are not named in the guide: verify them first.`, '']
  if (k.portal_fields.length) { L.push('## Developer portal fields', '', '| Field | Value | Note |', '|---|---|---|'); for (const f of k.portal_fields) L.push(`| ${f.field} | \`${f.value}\` | ${f.note} |`); L.push('') }
  if (k.redirect_uris.length) { L.push('## Redirect URIs', '', ...k.redirect_uris.map((u) => `- \`${u}\``), '') }
  if (k.scopes.length) { L.push('## Scopes (minimum for: ' + g.headline_tier + ')', ''); for (const s of k.scopes) L.push(`- \`${s.scope}\`${s.in_guide ? '' : ' ⚠ not in guide'}${s.warning ? ' ⚠ guide warns about this scope' : ''}: ${s.purpose}`, ...(s.warning ? [`  - Guide says: ${s.warning}`] : []), `  - Justification: ${s.justification}`); L.push('') }
  if (k.review_answers.length) { L.push('## Review form drafts', ''); for (const r of k.review_answers) L.push(`**${r.question}**`, '', r.draft, ''); }
  if (k.demo_video_script.length) { L.push('## Demo video shot list', '', ...k.demo_video_script.map((s, i) => `${i + 1}. ${s}`), '') }
  if (k.privacy_checklist.length) { L.push('## Privacy policy must cover', '', ...k.privacy_checklist.map((s) => `- [ ] ${s}`), '') }
  if (k.env.length) { L.push('## .env', '', '```', ...k.env.map((e) => `${e.name}=   # ${e.note}`), '```', '') }
  if (k.caveats.length) { L.push('## Double-check', '', ...k.caveats.map((c) => `- ${c}`), '') }
  return L.join('\n')
}

// Storage: committed kits for library guides, Redis (prod) or ./.data (local) for the rest.
const DATA = process.env.VERCEL ? '/tmp/greenlight-data' : path.join(process.cwd(), '.data')
const KITS = path.join(process.cwd(), 'data', 'kits')
const redis = async () => {
  if (!process.env.UPSTASH_REDIS_REST_URL) return null
  const { Redis } = await import('@upstash/redis')
  return new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
}
export async function getKit(slug: string): Promise<Kit | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null
  try { return JSON.parse(await fs.readFile(path.join(KITS, `${slug}.json`), 'utf8')) } catch {}
  const r = await redis()
  if (r) return (await r.get<Kit>(`kit:${slug}`)) ?? null
  try { return JSON.parse(await fs.readFile(path.join(DATA, 'kits', `${slug}.json`), 'utf8')) } catch { return null }
}
export async function saveKit(k: Kit) {
  const r = await redis()
  if (r) { await r.set(`kit:${k.slug}`, k); return }
  await fs.mkdir(path.join(DATA, 'kits'), { recursive: true })
  await fs.writeFile(path.join(DATA, 'kits', `${k.slug}.json`), JSON.stringify(k, null, 2))
}
