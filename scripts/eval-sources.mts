// Source-reading eval: on every library guide's candidate URLs, compare the old reader (plain fetch)
// with readSources (llms.txt, dead-link repair, browser rendering, sign-in pages left to the attempt).
// Both run now, on the same URLs, so page changes since the guide was made affect both equally.
// Usage: npx tsx scripts/eval-sources.mts [label]   (local Chrome renders; no model calls)
import { promises as fs } from 'fs'
import { fetchPage } from '../lib/fetchdocs'
import { readSources } from '../lib/sources'
import { openBrowser } from '../lib/browser'
import { unreadableReason } from '../lib/text'

const LABEL = process.argv[2] || 'current'
const files = (await fs.readdir('data/library')).filter((f) => f.endsWith('.json'))
const b = await openBrowser()
const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }
const reason = (p: { ok: boolean; status: number }) => (p.ok ? 'readable' : unreadableReason(p.status))
type Row = { app: string; orig_unreadable: number; orig_recovered: number; orig_left_to_attempt: number; before: Record<string, number>; after: Record<string, number>; repaired: number; rendered: number; skipped: number; llmsListed: number; llmsUsed: number }
const rows: Row[] = []
const tally = (xs: { ok: boolean; status: number }[]) => xs.reduce<Record<string, number>>((m, p) => ((m[reason(p)] = (m[reason(p)] || 0) + 1), m), {})
let i = 0
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < files.length) {
    const g = JSON.parse(await fs.readFile(`data/library/${files[i++]}`, 'utf8'))
    const urls: string[] = g.sources.map((s: { url: string }) => s.url)
    const hosts = [...new Set([g.developer_portal_url, ...g.sources.filter((s: { official?: boolean; ok: boolean }) => s.official && s.ok).map((s: { url: string }) => s.url)].map(hostOf).filter(Boolean))] as string[]
    const old = await Promise.all(urls.map((u) => fetchPage(u)))
    await new Promise((res) => setTimeout(res, 8000)) // one pass per run in production: let rate limits reset
    const now = await readSources(urls, { hosts, getBrowser: async () => b?.browser ?? null })
    // Like-for-like: of the original URLs the old reader could not use, how many are now readable
    // (directly, in the browser, or replaced by the matching llms.txt page), or correctly left to the attempt.
    const k = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '')
    const bad = new Set(old.map((p, j) => (p.ok ? '' : k(urls[j]))).filter(Boolean))
    const okNow = new Set(now.pages.filter((p) => p.ok).flatMap((p) => [k(p.url), p.replaces ? k(p.replaces) : '']))
    const okOrigNow = new Set(urls.filter((u, j) => !old[j].ok && now.pages.some((p) => p.ok && (k(p.url) === k(old[j].url) || k(p.url) === k(u)))).map(k))
    const recovered = [...bad].filter((u) => okNow.has(u) || okOrigNow.has(u)).length
    const left = [...bad].filter((u) => now.skipped.some((s) => k(s) === u)).length
    rows.push({ app: g.slug, orig_unreadable: bad.size, orig_recovered: recovered, orig_left_to_attempt: left, before: tally(old), after: tally(now.pages), repaired: now.repaired, rendered: now.rendered, skipped: now.skipped.length, llmsListed: now.llmsListed, llmsUsed: now.llmsUsed })
    process.stdout.write('.')
  }
}))
await b?.close()
const sum = (k: 'before' | 'after') => rows.reduce<Record<string, number>>((m, r) => { for (const [x, n] of Object.entries(r[k])) m[x] = (m[x] || 0) + n; return m }, {})
const add = (k: 'repaired' | 'rendered' | 'skipped' | 'llmsUsed') => rows.reduce((a, r) => a + r[k], 0)
const B = sum('before'), A = sum('after')
const unread = (m: Record<string, number>) => Object.entries(m).filter(([k]) => k !== 'readable').reduce((a, [, n]) => a + n, 0)
const summary = {
  label: LABEL, at: new Date().toISOString(), guides: rows.length,
  original_urls_unreadable: rows.reduce((a, r) => a + r.orig_unreadable, 0),
  of_those_now_readable: rows.reduce((a, r) => a + r.orig_recovered, 0),
  of_those_correctly_left_to_browser_attempt: rows.reduce((a, r) => a + r.orig_left_to_attempt, 0),
  all_pages_readable: `${B.readable || 0} → ${A.readable || 0} (after includes extra pages from llms.txt)`, all_pages_unreadable: `${unread(B)} → ${unread(A)}`,
  dead_links_replaced_from_llms_txt: add('repaired'), js_pages_read_in_browser: add('rendered'), signin_pages_left_to_attempt: add('skipped'),
  readable_pages_from_llms_txt: add('llmsUsed'), providers_with_llms_txt: rows.filter((r) => r.llmsListed).length,
  before_by_reason: B, after_by_reason: A,
}
console.log('\n' + JSON.stringify(summary, null, 2))
await fs.mkdir('data/evals/results', { recursive: true })
await fs.writeFile(`data/evals/results/sources-${LABEL}.json`, JSON.stringify({ ...summary, rows }, null, 2))
