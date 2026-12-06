// Claim-checker eval: runs the production checker (lib/checker.ts) on a fixed set of true and
// false claims against snapshot pages, several times, and reports catch rate and false alarms.
// Usage: npx tsx --env-file=.env.local scripts/eval-checker.mts [runs=3] [label]
import { promises as fs } from 'fs'
import { judge, EVIDENCE_CHARS } from '../lib/checker'

type Case = { id: string; app: string; ev: string[]; truth: boolean; type: string; claim: string; quote?: string }
const RUNS = Number(process.argv[2] || 3)
const LABEL = process.argv[3] || 'current'
const { cases } = JSON.parse(await fs.readFile('data/evals/checker-cases.json', 'utf8')) as { cases: Case[] }
const page = async (app: string, id: string) => fs.readFile(`data/evals/pages/${app}-${id}.txt`, 'utf8')

// Validate the test set itself: every true claim's quote must be on its cited page.
const where: Record<string, number> = {}
for (const c of cases.filter((c) => c.truth)) {
  // Whitespace-insensitive: some pages wrap sentences across lines. Position is in the original text.
  const raw = await page(c.app, c.ev[0])
  const rx = new RegExp(c.quote!.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'))
  const pos = raw.search(rx)
  if (pos < 0) throw new Error(`Quote not found for ${c.id}`)
  where[c.id] = pos
}

// Same shape as production: one checker call per app, true and false claims mixed in a fixed shuffled order.
const order = (xs: Case[]) => [...xs].sort((a, b) => (a.id.split('').reverse().join('') < b.id.split('').reverse().join('') ? -1 : 1))
const apps = [...new Set(cases.map((c) => c.app))]
const verdicts: Record<string, string[]> = Object.fromEntries(cases.map((c) => [c.id, []]))
for (let run = 0; run < RUNS; run++) {
  await Promise.all(apps.map(async (app) => {
    const list = order(cases.filter((c) => c.app === app))
    const ids = [...new Set(list.flatMap((c) => c.ev))]
    const text = new Map(await Promise.all(ids.map(async (id) => [id, await page(app, id)] as [string, string])))
    const res = await judge(list.map((c) => ({ text: c.claim, ev: c.ev })), text)
    list.forEach((c, n) => verdicts[c.id].push(res.find((r) => r.n === n)?.supported ?? 'missing'))
  }))
  process.stdout.write(`run ${run + 1}/${RUNS} done\n`)
}

const pass = (c: Case, v: string) => (c.truth ? v === 'yes' || v === 'partly' : v === 'no')
const all = cases.flatMap((c) => verdicts[c.id].map((v) => ({ c, v })))
const fal = all.filter((x) => !x.c.truth), tru = all.filter((x) => x.c.truth)
const caught = fal.filter((x) => x.v === 'no').length
const alarms = tru.filter((x) => x.v === 'no').length
const pct = (a: number, b: number) => `${Math.round((100 * a) / b)}%`
const byType: Record<string, string> = {}
for (const t of [...new Set(cases.map((c) => c.type))]) {
  const xs = all.filter((x) => x.c.type === t)
  byType[t] = `${xs.filter((x) => pass(x.c, x.v)).length}/${xs.length}`
}
const summary = {
  label: LABEL, model: process.env.GEMINI_MODEL_FAST || 'gemini-3.8-flash', evidence_chars: EVIDENCE_CHARS, runs: RUNS, at: new Date().toISOString(),
  false_claims_caught: `${caught}/${fal.length} (${pct(caught, fal.length)})`,
  true_claims_wrongly_downgraded: `${alarms}/${tru.length} (${pct(alarms, tru.length)})`,
  pass_by_type: byType,
  failures: cases.filter((c) => verdicts[c.id].some((v) => !pass(c, v))).map((c) => ({ id: c.id, truth: c.truth, type: c.type, verdicts: verdicts[c.id].join(','), quote_at: where[c.id], claim: c.claim })),
}
console.log(JSON.stringify(summary, null, 2))
await fs.mkdir('data/evals/results', { recursive: true })
await fs.writeFile(`data/evals/results/checker-${LABEL}.json`, JSON.stringify({ ...summary, verdicts }, null, 2))
