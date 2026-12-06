import type { Browser } from 'playwright-core'
import { fetchPage, englishUrl } from './fetchdocs'
import { readRendered } from './browser'
import { isAppPage } from './text'

/**
 * Reading the candidate pages for a guide. Four rules, each measured on the library's failed sources:
 *  1. llms.txt: many providers publish an index of their real doc pages for agents. We use it to add
 *     known-good pages and to replace suggested URLs that turn out not to exist.
 *  2. A page that loads (200) but has almost no text is drawn by JavaScript: read it in the real browser.
 *  3. Sign-in pages and dashboards are not documentation. They are left to the browser attempt.
 *  4. A site that blocks automated reading (401/403/429, or a bot challenge) is respected: no retry in a
 *     browser. We look for the same topic in that provider's llms.txt instead.
 */

export type Page = { url: string; title: string; text: string; ok: boolean; status: number; read_via: 'fetch' | 'browser'; replaces?: string }
type Entry = { url: string; title: string; desc: string }

const BLOCKED = new Set([401, 403, 429])
const RELEVANT = /(oauth|authori[sz]|scope|permission|consent|redirect|app review|review|verif|marketplace|publish|distribut|partner|security|install|production|listing|submission|app directory|token)/i
const STOP = new Set(['docs', 'doc', 'api', 'apis', 'en', 'us', 'en-us', 'v1', 'v2', 'v3', 'reference', 'guides', 'guide', 'apps', 'app', 'developer', 'developers', 'documentation', 'html', 'md', 'www', 'com', 'platform', 'the', 'and', 'for', 'with', 'how', 'to'])
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t))

/** Fetch https://<host>/llms.txt for each host and parse its markdown links. Missing files are ignored. */
export async function llmsIndex(hosts: string[]): Promise<Entry[]> {
  const lists = await Promise.all([...new Set(hosts)].slice(0, 4).map(async (h) => {
    try {
      const r = await fetch(`https://${h}/llms.txt`, { headers: { accept: 'text/plain,text/markdown' }, signal: AbortSignal.timeout(6000) })
      const type = r.headers.get('content-type') || ''
      if (!r.ok || /html/.test(type)) return []
      const body = (await r.text()).slice(0, 400_000)
      const out: Entry[] = []
      for (const m of body.matchAll(/\[([^\]]{2,160})\]\((https?:\/\/[^)\s]+)\)(?:\s*[:\-–]\s*([^\n]{0,200}))?/g)) out.push({ title: m[1].trim(), url: m[2], desc: (m[3] || '').trim() })
      return out
    } catch { return [] }
  }))
  const seen = new Set<string>()
  return lists.flat().filter((e) => (seen.has(e.url) ? false : (seen.add(e.url), true)))
}

/** The llms.txt entries most likely to be about OAuth apps and approval, best first. */
export function relevant(entries: Entry[], n: number): Entry[] {
  return entries
    .map((e) => ({ e, s: (e.title + ' ' + e.desc + ' ' + e.url).match(new RegExp(RELEVANT.source, 'gi'))?.length ?? 0 }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.e)
}

/** For a URL that 404'd or was blocked: the same-provider llms.txt entry whose path and title share the most words with it. */
export function replacement(dead: string, entries: Entry[], taken: Set<string>): Entry | undefined {
  let host = ''
  try { host = new URL(dead).hostname.replace(/^www\./, '').split('.').slice(-2).join('.') } catch { return }
  const want = new Set(tokens(new URL(dead).pathname))
  if (!want.size) return
  let best: Entry | undefined, score = 0
  for (const e of entries) {
    if (taken.has(key(e.url)) || !e.url.includes(host)) continue
    const s = tokens(e.url + ' ' + e.title).filter((t) => want.has(t)).length
    if (s > score) { best = e; score = s }
  }
  return score >= 1 ? best : undefined
}

const key = (u: string) => englishUrl(u).replace(/#.*$/, '').replace(/\/$/, '')
const CHALLENGE = /(just a moment|attention required|verify you are human|access denied|are you a robot|captcha)/i

/**
 * Fetch candidates, repair dead ones from llms.txt, and render JavaScript-only pages in the browser.
 * getBrowser is called only if some page needs rendering, so runs that don't need it pay nothing.
 */
export async function readSources(candidates: string[], opts: { hosts: string[]; max?: number; getBrowser?: () => Promise<Browser | null> }) {
  const max = opts.max ?? 16
  const index = await llmsIndex(opts.hosts)
  const titleOf = new Map(index.map((e) => [key(e.url), e.title]))
  const seen = new Set<string>()
  const skipped: string[] = []
  const list: string[] = []
  // Rule 3: sign-in pages and dashboards go to the browser attempt, not the source list.
  for (const u of candidates) if (isAppPage(u)) skipped.push(u)
  const ordered = [...candidates.filter((u) => !isAppPage(u)), ...relevant(index, 6).map((e) => e.url)]
  for (const u of ordered) {
    if (!/^https?:\/\//.test(u) || /vertexaisearch|grounding-api-redirect/.test(u)) continue
    const k = key(u); if (seen.has(k)) continue
    seen.add(k); list.push(u)
  }
  // Keep llms.txt picks inside the budget even when the model suggested many URLs.
  const llmsPicks = list.filter((u) => titleOf.has(key(u)))
  const others = list.filter((u) => !titleOf.has(key(u)))
  const budgeted = [...others.slice(0, max - Math.min(llmsPicks.length, 4)), ...llmsPicks].slice(0, max)

  const fetchOne = async (u: string): Promise<Page> => {
    const p = await fetchPage(u)
    const t = titleOf.get(key(u))
    return { ...p, title: p.title && p.title !== p.url ? p.title : t || p.title, read_via: 'fetch' }
  }
  let pages = await Promise.all(budgeted.map(fetchOne))

  // Rule 1 + 4: replace pages that don't exist or are blocked with a matching llms.txt page.
  const taken = new Set(budgeted.map(key))
  let repaired = 0
  pages = await Promise.all(pages.map(async (p) => {
    if (p.ok || !(p.status === 404 || p.status === 410 || BLOCKED.has(p.status))) return p
    const e = replacement(p.url, index, taken)
    if (!e) return p
    taken.add(key(e.url))
    const q = await fetchOne(e.url)
    if (!q.ok) return p
    repaired++
    return { ...q, replaces: p.url }
  }))

  // Rule 2: loaded fine but almost no text → render it. Never for blocked pages (rule 4).
  let rendered = 0
  const thin = pages.map((p, i) => ({ p, i })).filter(({ p }) => !p.ok && p.status >= 200 && p.status < 300).slice(0, 4)
  if (thin.length && opts.getBrowser) {
    const b = await opts.getBrowser().catch(() => null)
    if (b) await Promise.all(thin.map(async ({ p, i }) => {
      try {
        const r = await readRendered(b, p.url)
        if (BLOCKED.has(r.status) || CHALLENGE.test(r.title)) { pages[i] = { ...p, status: r.status || 403 }; return }
        if (r.text.length > 400) { pages[i] = { ...p, title: r.title || p.title, text: r.text.slice(0, 14000), ok: true, read_via: 'browser' }; rendered++ }
      } catch { /* keep the unreadable page */ }
    }))
  }

  return { pages, candidates: budgeted.length, llmsListed: index.length, llmsUsed: pages.filter((p) => p.ok && titleOf.has(key(p.url))).length, repaired, rendered, skipped }
}
