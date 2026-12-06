import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'
import { fetchPage } from './fetchdocs'
import type { Guide } from './schema'

/**
 * Source change monitor: re-reads the official pages every library guide cites and records when one changes or
 * stops loading. No model calls, so it can run every day for free. A page that changed after a guide was written
 * means the guide may be stale; a page that no longer loads means a citation is dead.
 *
 * Each page is stored as hashes of its paragraphs, so a change can be sized ("8% of the page") and small noise
 * (a date, a counter) ignored. State lives in Redis in production, else in data/monitor/state.json, which also
 * seeds production with the baseline taken when the monitor was added.
 */
export type PageState = {
  h: string // hash of the whole text
  p: string[] // hashes of paragraphs of 40+ characters
  status: number
  ok: boolean
  fmt?: 'html' | 'text' // some docs sites send Markdown to bots and HTML to browsers, and switch between them
  checked_at: string
  first_checked_at: string
  changed_at?: string
  change?: number // share of paragraphs that differ, at the last real change
  sample?: string // the first new paragraph, at the last real change
  failing_since?: string
}
export type MonitorState = { pages: Record<string, PageState>; last_sweep?: { at: string; checked: number; ms: number } }

const FILE = path.join(process.cwd(), 'data', 'monitor', 'state.json')
const REAL_CHANGE = 0.02 // under 2% of paragraphs changed counts as noise
const sha = (s: string, n = 16) => createHash('sha256').update(s).digest('hex').slice(0, n)

const redis = async () => {
  if (!process.env.UPSTASH_REDIS_REST_URL) return null
  const { Redis } = await import('@upstash/redis')
  return new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
}

async function committed(): Promise<MonitorState> {
  try { return JSON.parse(await fs.readFile(FILE, 'utf8')) } catch { return { pages: {} } }
}

export async function loadState(): Promise<MonitorState> {
  const r = await redis()
  if (!r) return committed()
  const [pages, last] = await Promise.all([r.hgetall<Record<string, PageState>>('mon:pages'), r.get<MonitorState['last_sweep']>('mon:last')])
  // Production starts from the committed baseline; Redis holds every page checked since, so a partial sweep loses nothing.
  const base = await committed()
  return { pages: { ...base.pages, ...(pages ?? {}) }, last_sweep: last ?? base.last_sweep }
}

/** Every official page the library cites, with the guides that cite it. Pages read only in a browser are skipped: a plain fetch can't see them. */
export function watchList(guides: Guide[]) {
  const m = new Map<string, { slug: string; id: string; generated_at: string }[]>()
  for (const g of guides) for (const s of g.sources) {
    if (!s.ok || s.official === false || s.read_via === 'browser') continue
    m.set(s.url, [...(m.get(s.url) ?? []), { slug: g.slug, id: s.id, generated_at: g.generated_at }])
  }
  return m
}

function paragraphs(text: string) {
  return [...new Set(text.split('\n').map((l) => l.trim()).filter((l) => l.length >= 40))].slice(0, 300)
}

/** Check pages, least recently checked first, until the time budget runs out. Returns the updated state. */
export async function sweep(urls: string[], budgetMs = 240_000): Promise<MonitorState> {
  const t0 = Date.now()
  const state = await loadState()
  const order = [...urls].sort((a, b) => (state.pages[a]?.checked_at ?? '').localeCompare(state.pages[b]?.checked_at ?? ''))
  const updated: Record<string, PageState> = {}
  let i = 0
  const worker = async () => {
    while (i < order.length && Date.now() - t0 < budgetMs) {
      const url = order[i++]
      const now = new Date().toISOString()
      const prev = state.pages[url]
      const page = await fetchPage(url, 400_000)
      if (!page.ok) {
        updated[url] = { ...(prev ?? { h: '', p: [], first_checked_at: now }), status: page.status, ok: false, checked_at: now, failing_since: prev?.ok === false ? prev.failing_since ?? now : now }
        continue
      }
      const paras = paragraphs(page.text)
      const p = paras.map((x) => sha(x, 8))
      const fmt = /html/.test(page.type ?? '') ? 'html' : 'text'
      const next: PageState = { ...(prev ?? { first_checked_at: now }), h: sha(page.text), p, fmt, status: page.status, ok: true, checked_at: now, failing_since: undefined }
      // A format switch rewrites every paragraph, so it starts a new baseline instead of counting as a change.
      if (prev?.p.length && prev.h !== next.h && (!prev.fmt || prev.fmt === fmt)) {
        const before = new Set(prev.p)
        const fresh = p.map((x, k) => [x, k] as const).filter(([x]) => !before.has(x))
        const removed = prev.p.filter((x) => !p.includes(x)).length
        const diff = fresh.length + removed, share = diff / (p.length + prev.p.length || 1)
        if (share >= REAL_CHANGE && diff >= 2) {
          next.changed_at = now; next.change = Math.round(share * 1000) / 1000
          next.sample = fresh.length ? paras[fresh[0][1]].slice(0, 220) : '(paragraphs removed)'
        }
      }
      updated[url] = next
    }
  }
  await Promise.all(Array.from({ length: 12 }, worker))
  const pages = { ...state.pages, ...updated }
  const last_sweep = { at: new Date().toISOString(), checked: Object.keys(updated).length, ms: Date.now() - t0 }
  const r = await redis()
  if (r) {
    const entries = Object.entries(updated)
    for (let k = 0; k < entries.length; k += 50) await r.hset('mon:pages', Object.fromEntries(entries.slice(k, k + 50)))
    await r.set('mon:last', last_sweep)
  } else {
    await fs.mkdir(path.dirname(FILE), { recursive: true })
    await fs.writeFile(FILE, JSON.stringify({ pages, last_sweep }) + '\n')
  }
  return { pages, last_sweep }
}

/** What /ops shows: pages that changed after the guide citing them was written, and pages that stopped loading. */
export function drift(state: MonitorState, watch: ReturnType<typeof watchList>) {
  const changed: { url: string; guides: { slug: string; id: string }[]; at: string; change: number; sample: string }[] = []
  const dead: { url: string; guides: { slug: string; id: string }[]; status: number; since: string }[] = []
  for (const [url, cites] of watch) {
    const s = state.pages[url]
    if (!s) continue
    const stale = cites.filter((c) => s.changed_at && s.changed_at > c.generated_at)
    if (stale.length) changed.push({ url, guides: stale.map(({ slug, id }) => ({ slug, id })), at: s.changed_at!, change: s.change ?? 0, sample: s.sample ?? '' })
    // Two failed checks in a row, so a one-off 403 or timeout isn't an alert.
    if (!s.ok && s.failing_since && s.failing_since < s.checked_at) dead.push({ url, guides: cites.map(({ slug, id }) => ({ slug, id })), status: s.status, since: s.failing_since ?? s.checked_at })
  }
  const checked = [...watch.keys()].filter((u) => state.pages[u]).length
  const baseline = Object.values(state.pages).map((p) => p.first_checked_at).sort()[0]
  return { watched: watch.size, checked, baseline, changed, dead }
}
