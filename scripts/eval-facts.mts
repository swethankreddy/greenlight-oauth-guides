// Key-fact eval: does each spot-checked guide still state the facts a person verified? Catches the failure the
// checker cannot: a regeneration that silently drops a true, important fact (Slack's listing threshold did).
// One cheap model call per app (~$0.004). Usage: npm run eval:facts
import { readFileSync, writeFileSync } from 'fs'
import { z } from 'zod'
import { structured, FAST } from '../lib/gemini'
import { toMarkdown } from '../lib/markdown'

type Fact = { id: string; fact: string; basis: string }
const golden: { apps: Record<string, Fact[]> } = JSON.parse(readFileSync('data/evals/key-facts.json', 'utf8'))
const Verdicts = z.object({ results: z.array(z.object({ id: z.string(), verdict: z.enum(['stated', 'missing', 'contradicted']), quote: z.string().describe('The guide sentence that states or contradicts it; empty if missing') })) })

const apps: { slug: string; generated_at: string; facts: (Fact & { verdict: string; quote: string })[] }[] = []
for (const [slug, facts] of Object.entries(golden.apps)) {
  const g = JSON.parse(readFileSync(`data/library/${slug}.json`, 'utf8'))
  const prompt = `You are grading an OAuth setup guide against facts a person verified on the provider's docs.
For each fact, answer:
- "stated": the guide says this, in any wording (the same meaning; extra detail is fine)
- "contradicted": the guide says something incompatible with it
- "missing": the guide does not say it
Be strict: a vaguer statement that loses the fact's key detail (a number, a condition, a name) is "missing".
Quote the guide sentence you relied on.

FACTS:
${facts.map((f) => `${f.id}: ${f.fact}`).join('\n')}

GUIDE:
${toMarkdown(g)}`
  const r = await structured(Verdicts, prompt, FAST())
  apps.push({ slug, generated_at: g.generated_at, facts: facts.map((f) => ({ ...f, verdict: r.results.find((x) => x.id === f.id)?.verdict ?? 'missing', quote: r.results.find((x) => x.id === f.id)?.quote ?? '' })) })
  console.log(slug, apps.at(-1)!.facts.map((f) => `${f.id}=${f.verdict}`).join(' '))
}
const all = apps.flatMap((a) => a.facts)
const out = { run_at: new Date().toISOString(), model: FAST(), stated: all.filter((f) => f.verdict === 'stated').length, missing: all.filter((f) => f.verdict === 'missing').length, contradicted: all.filter((f) => f.verdict === 'contradicted').length, total: all.length, apps }
writeFileSync('data/evals/results/key-facts.json', JSON.stringify(out, null, 2) + '\n')
console.log(`stated ${out.stated}/${out.total}, missing ${out.missing}, contradicted ${out.contradicted}`)
