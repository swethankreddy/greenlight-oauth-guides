/** Fetch a public page and reduce it to readable text. No login, no cookies. */
import { decodeEntities } from './text'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36 GreenlightGuideBot/0.1'

export async function resolveRedirect(url: string): Promise<string> {
  // Google grounding returns vertexaisearch redirect links; follow them to the real page.
  if (!/vertexaisearch\.cloud\.google\.com|grounding-api-redirect/.test(url)) return url
  try {
    const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) })
    return r.headers.get('location') || url
  } catch { return url }
}

export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  let s = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<h([1-6])[^>]*>/gi, '\n## ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'")
  s = s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n')
  return { title, text: s }
}

/** Search results often carry a language setting (?hl=bn, ?hl=zh-cn): Google then serves a machine
 *  translation. Ask for the English original, so sources are readable and nothing is lost in translation. */
export function englishUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.searchParams.has('hl')) u.searchParams.set('hl', 'en')
    return u.toString()
  } catch { return url }
}

// Be polite to doc sites: at most 2 requests at a time per host, 300 ms apart (hosted docs like ReadMe
// rate-limit bursts). If a site says 429 (too many requests),
// wait as long as it asks (up to 5 s) and try once more. That honours the limit; it never works around it.
const active = new Map<string, number>()
const waiting = new Map<string, (() => void)[]>()
const lastStart = new Map<string, number>()
async function slot<T>(host: string, fn: () => Promise<T>): Promise<T> {
  if ((active.get(host) || 0) >= 2) await new Promise<void>((res) => waiting.set(host, [...(waiting.get(host) || []), res]))
  active.set(host, (active.get(host) || 0) + 1)
  const gap = 300 - (Date.now() - (lastStart.get(host) || 0))
  lastStart.set(host, Date.now() + Math.max(0, gap))
  if (gap > 0) await new Promise((res) => setTimeout(res, gap))
  try { return await fn() } finally {
    active.set(host, (active.get(host) || 1) - 1)
    const next = waiting.get(host)?.shift(); next?.()
  }
}
const politeFetch = (url: string) => {
  const host = (() => { try { return new URL(url).hostname } catch { return url } })()
  const go = () => fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,text/plain,*/*', 'accept-language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(12000) })
  return slot(host, async () => {
    const r = await go()
    if (r.status !== 429) return r
    const wait = Math.min(5000, (Number(r.headers.get('retry-after')) || 1.5) * 1000)
    await new Promise((res) => setTimeout(res, wait))
    return go()
  })
}

export async function fetchPage(rawUrl: string, maxChars = 14000): Promise<{ url: string; title: string; text: string; ok: boolean; status: number; type?: string }> {
  const url = englishUrl(rawUrl)
  try {
    const r = await politeFetch(url)
    const type = r.headers.get('content-type') || ''
    if (!r.ok || !/html|text|markdown|json/.test(type)) return { url: r.url || url, title: '', text: '', ok: false, status: r.status }
    const body = await r.text()
    const { title, text } = /html/.test(type) ? htmlToText(body) : { title: url, text: body }
    return { url: r.url || url, title: title || new URL(url).hostname, text: text.slice(0, maxChars), ok: text.length > 400, status: r.status, type }
  } catch {
    return { url, title: '', text: '', ok: false, status: 0 }
  }
}
