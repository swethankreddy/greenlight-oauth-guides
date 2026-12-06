import type { Guide, Item } from './schema'
import { kindOf, headlineDoubt } from './evidence'

const fmtMin = (a: number, b: number) => (b >= 120 ? `${Math.round(a / 60 * 10) / 10}–${Math.round(b / 60 * 10) / 10} h` : `${a}–${b} min`)
export const handsOn = (g: Guide) => fmtMin(g.hands_on_min, g.hands_on_max)
export const waitText = (g: Guide) => (g.wait_max_days <= 0 ? 'none' : g.wait_min_days === g.wait_max_days ? `~${g.wait_max_days} days` : `${g.wait_min_days}–${g.wait_max_days} days`)

export function toMarkdown(g: Guide, base = '', composioNote?: string): string {
  const tag = (it: Item) => `[${kindOf(it, g)}${it.ev.length ? ': ' + it.ev.join(', ') : ''}]`
  const L: string[] = []
  if (base) L.push(`<img src="${base}/api/logo/${g.slug}" alt="${g.app_name.replace(/"/g, '')} icon" width="48" height="48">`, '')
  L.push(`# ${g.app_name}: OAuth app setup guide`, '')
  L.push(`> ${g.one_liner}`, '')
  if (composioNote) L.push(`**Composio:** ${composioNote}`, '')
  const doubt = headlineDoubt(g)
  if (doubt) L.push(`**Headline unconfirmed:** ${doubt} Treat the difficulty and wait below as a best guess.`, '')
  L.push(`- **Difficulty:** ${g.difficulty}/5 (${g.band})`)
  L.push(`- **Your hands-on time:** ${handsOn(g)}`)
  L.push(`- **Waiting on ${g.company || 'the provider'}:** ${waitText(g)} ${tag(g.wait_basis)}`)
  L.push(`- **Next step:** ${g.next_step}`)
  if (g.developer_portal_url) L.push(`- **Developer portal:** ${g.developer_portal_url}`)
  L.push(`- **Generated:** ${g.generated_at.slice(0, 10)} (${g.mode})${base ? ` · ${base}/g/${g.slug}` : ''}`)
  if (base) L.push(`- **Setup kit** (portal fields, minimum scopes, review drafts): ${base}/api/guides/${g.slug}/kit?format=md`)
  L.push('')
  if (g.tiers?.length) { L.push('## Depends on what your agent does', ''); g.tiers.forEach((t) => L.push(`- **${t.use_case}** (${t.access}): ${t.scopes}. ${t.text} ${tag(t)}${t.use_case === g.headline_tier ? ' ← this guide' : ''}`)); L.push('') }
  L.push('## Steps', '')
  g.steps.forEach((s, i) => L.push(`${i + 1}. **${s.title}** (${s.owner}${s.minutes ? `, ~${s.minutes} min` : ''}): ${s.text} ${tag(s)}`))
  L.push('', '## Requirements', '', ...g.requirements.map((r) => `- ${r.text} ${tag(r)}`))
  L.push('', '## Nuances and gotchas', '', ...g.nuances.map((r) => `- ${r.text} ${tag(r)}`))
  L.push('', '## What an agent can do', '', ...g.agent_can.map((x) => `- ${x}`))
  L.push('', '## What you must do yourself', '', ...g.you_must.map((x) => `- ${x}`))
  L.push('', '## If you get blocked', '', ...g.blockers.map((b) => `- **${b.text}** → ${b.fix} ${tag(b)}`))
  L.push('', '## Could not verify', '', ...g.open_questions.map((x) => `- ${x}`))
  L.push('', '## Evidence', '')
  g.attempts.forEach((a) => L.push(`- **${a.id}** (tested, ${a.via}, ${a.at.slice(0, 10)}): ${a.observation}`))
  g.sources.filter((s) => s.ok).forEach((s) => L.push(`- **${s.id}** (source, read ${s.accessed_at.slice(0, 10)}): [${s.title}](${s.url})`))
  L.push('', '_Labels: tested = seen in a real browser attempt; sourced = stated in a page we fetched; uncertain = unverified, conflicting or inferred._')
  return L.join('\n')
}
