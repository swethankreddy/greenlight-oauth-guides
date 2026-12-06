// Apply the "tested needs browser-only support" check (lib/checker.ts testedPass) to committed library guides.
// Attempt text = the saved observation, plus the recorded page text for signed-in walk steps.
// Usage: npx tsx scripts/retest-library.mts [slug ...]   (no slugs = every library guide)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs'
import { testedPass } from '../lib/checker'
import { allItems, kindOf } from '../lib/evidence'

const NOTE = 'claim(s) cite the browser but were only partly seen there, so they are labelled by their docs instead of “tested”.'
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync('data/library').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
const total = { before: 0, after: 0, narrowed: 0 }
for (const s of slugs) {
  const f = `data/library/${s}.json`, g = JSON.parse(readFileSync(f, 'utf8'))
  if (g.checks.notes.some((n: string) => n.endsWith(NOTE))) { console.log(`${s}: already checked`); const t = allItems(g).filter(({ item }: any) => kindOf(item, g) === 'tested').length; total.before += t; total.after += t; continue }
  const walk = existsSync(`data/walks/${s}.json`) ? JSON.parse(readFileSync(`data/walks/${s}.json`, 'utf8')).attempts : []
  const attemptText = new Map<string, string>(g.attempts.map((a: any) => [a.id, a.observation + '\n' + (walk.find((w: any) => w.shot === a.shot)?.text ?? '').slice(0, 1500)]))
  const items = allItems(g).filter(({ item }: any) => item.ev.length && !item.unsure)
  const before = allItems(g).filter(({ item }: any) => kindOf(item, g) === 'tested').length
  const statements = items.map(({ item }: any) => ({ ev: item.ev, text: `${item.title ? item.title + ': ' : ''}${item.text}` }))
  const narrowed = await testedPass(statements, attemptText)
  for (const r of narrowed) { const it: any = items[r.n].item; it.ev = r.ev; if (!r.ev.length) it.unsure = true }
  if (narrowed.length) g.checks.notes.push(`${narrowed.length} ${NOTE}`)
  writeFileSync(f, JSON.stringify(g, null, 2) + '\n')
  const after = allItems(g).filter(({ item }: any) => kindOf(item, g) === 'tested').length
  total.before += before; total.after += after; total.narrowed += narrowed.length
  console.log(`${s}: tested ${before} → ${after}`)
}
console.log('TOTAL', total)
