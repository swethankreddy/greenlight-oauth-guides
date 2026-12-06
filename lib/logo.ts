import { promises as fs } from 'fs'
import path from 'path'

/**
 * App icons, taken from each app's own website: the icon the site declares for itself
 * (apple-touch-icon or icon link, largest first), else /apple-touch-icon.png, else /favicon.ico.
 * No third-party favicon service. Library icons are committed in data/logos; others are fetched
 * once on first view and cached (Redis in production, ./.data locally), including "no icon found".
 */

// Products that live on a parent company's domain, or whose portal host says nothing about the product.
const HOMEPAGE: Record<string, string> = {
  gmail: 'https://mail.google.com', 'google-calendar': 'https://calendar.google.com', 'google-drive': 'https://drive.google.com',
  'google-sheets': 'https://sheets.google.com', youtube: 'https://www.youtube.com', 'microsoft-outlook': 'https://outlook.live.com',
  'microsoft-teams': 'https://teams.microsoft.com', onedrive: 'https://onedrive.live.com', instagram: 'https://www.instagram.com',
  'facebook-pages-meta-graph-api': 'https://www.facebook.com', bitbucket: 'https://bitbucket.org', jira: 'https://www.atlassian.com/software/jira',
  'dropbox-sign': 'https://sign.dropbox.com', quickbooks: 'https://quickbooks.intuit.com', 'zoho-crm': 'https://www.zoho.com/crm/',
  freshdesk: 'https://www.freshworks.com/freshdesk/', square: 'https://squareup.com', canva: 'https://www.canva.com', twitch: 'https://www.twitch.tv',
  zoom: 'https://zoom.us', stripe: 'https://stripe.com', shopify: 'https://www.shopify.com', slack: 'https://slack.com', x: 'https://x.com',
  salesforce: 'https://www.salesforce.com', wordpress: 'https://wordpress.com', xero: 'https://www.xero.com', typeform: 'https://www.typeform.com',
  clickup: 'https://clickup.com', asana: 'https://asana.com', 'zendesk': 'https://www.zendesk.com', 'hubspot': 'https://www.hubspot.com',
}

// Products whose website hides the icon behind a login: the maker's own published icon.
const ICON: Record<string, string> = {
  gmail: 'https://ssl.gstatic.com/images/branding/product/2x/gmail_2020q4_48dp.png',
  'google-calendar': 'https://ssl.gstatic.com/images/branding/product/2x/calendar_2020q4_48dp.png',
  'google-drive': 'https://ssl.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png',
  'google-sheets': 'https://ssl.gstatic.com/images/branding/product/2x/sheets_2020q4_48dp.png',
}
export const iconOverride = (slug: string) => ICON[slug]

export function homepageFor(g: { slug: string; homepage?: string; developer_portal_url?: string }): string {
  if (HOMEPAGE[g.slug]) return HOMEPAGE[g.slug]
  if (g.homepage && /^https?:\/\//.test(g.homepage)) return g.homepage
  try {
    const h = new URL(g.developer_portal_url || '').hostname.split('.')
    const n = /^(co|com|org|net)$/.test(h[h.length - 2] ?? '') && h.length > 2 ? 3 : 2
    return `https://www.${h.slice(-n).join('.')}`
  } catch { return '' }
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36 GreenlightGuideBot/0.1'
type Icon = { bytes: Buffer; type: string }

async function getImage(url: string): Promise<Icon | null> {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(8000) })
    const type = (r.headers.get('content-type') || '').split(';')[0].trim()
    if (!r.ok || !/^image\//.test(type)) return null
    const bytes = Buffer.from(await r.arrayBuffer())
    return bytes.length > 200 && bytes.length < 400_000 ? { bytes, type } : null
  } catch { return null }
}

/** Find and download the icon a website declares for itself. */
export async function findIcon(homepage: string): Promise<Icon | null> {
  if (!homepage) return null
  let base = homepage, html = ''
  try {
    const r = await fetch(homepage, { headers: { 'user-agent': UA, 'accept-language': 'en' }, redirect: 'follow', signal: AbortSignal.timeout(10000) })
    base = r.url || homepage
    // Icon links live in <head>, which some sites push past 1 MB with inline code.
    if (r.ok) { const t = (await r.text()).slice(0, 2_000_000); const end = t.search(/<\/head>/i); html = end > 0 ? t.slice(0, end) : t }
  } catch { /* fall through to well-known paths */ }
  const links: { href: string; score: number }[] = []
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0]
    const rel = tag.match(/\brel=["']?([^"'>]+)/i)?.[1]?.toLowerCase() || ''
    const href = tag.match(/\bhref=["']?([^"'\s>]+)/i)?.[1]
    if (!href || !/icon/.test(rel) || /mask-icon/.test(rel)) continue
    const size = Number(tag.match(/\bsizes=["']?(\d+)/i)?.[1] || 0)
    // Prefer apple-touch-icon (square, ~180px, usually on a solid background), then the largest icon.
    const score = (rel.includes('apple-touch-icon') ? 1000 : 0) + (size || (/\.svg/i.test(href) ? 512 : 32)) - (size > 512 ? 400 : 0)
    try { links.push({ href: new URL(href.replace(/&amp;/g, '&'), base).toString(), score }) } catch {}
  }
  const origin = new URL(base).origin
  // At most 4 declared icons, then always the well-known paths (broken declared links shouldn't hide them).
  const tries = [...links.sort((a, b) => b.score - a.score).map((l) => l.href).slice(0, 4), `${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`]
  for (const u of [...new Set(tries)]) {
    const img = await getImage(u)
    if (img) return img
  }
  return null
}

// ---- storage ----
const EXT: Record<string, string> = { 'image/png': 'png', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]))
const COMMITTED = path.join(process.cwd(), 'data', 'logos')
const LOCAL = process.env.VERCEL ? '/tmp/greenlight-data/logos' : path.join(process.cwd(), '.data', 'logos')
const redis = async () => {
  if (!process.env.UPSTASH_REDIS_REST_URL) return null
  const { Redis } = await import('@upstash/redis')
  return new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
}

/** Committed icon file for a slug, if any. */
export async function committedIcon(slug: string): Promise<Icon | null> {
  for (const ext of ['png', 'svg', 'ico', 'jpg', 'webp', 'gif']) {
    try { return { bytes: await fs.readFile(path.join(COMMITTED, `${slug}.${ext}`)), type: TYPE[ext] } } catch {}
  }
  return null
}

/** Cached icon: an Icon, 'none' (looked before and found nothing), or null (never looked). */
export async function cachedIcon(slug: string): Promise<Icon | 'none' | null> {
  const r = await redis()
  if (r) {
    const v = await r.get<{ type: string; b64: string } | 'none'>(`logo:${slug}`)
    return v === 'none' ? 'none' : v ? { type: v.type, bytes: Buffer.from(v.b64, 'base64') } : null
  }
  try { const j = JSON.parse(await fs.readFile(path.join(LOCAL, `${slug}.json`), 'utf8')); return j === 'none' ? 'none' : { type: j.type, bytes: Buffer.from(j.b64, 'base64') } } catch { return null }
}

export async function cacheIcon(slug: string, icon: Icon | null) {
  const v = icon ? { type: icon.type, b64: icon.bytes.toString('base64') } : 'none'
  const r = await redis()
  if (r) { await r.set(`logo:${slug}`, v, { ex: icon ? 60 * 60 * 24 * 90 : 60 * 60 * 24 * 7 }); return }
  await fs.mkdir(LOCAL, { recursive: true })
  await fs.writeFile(path.join(LOCAL, `${slug}.json`), JSON.stringify(v))
}

export const extFor = (type: string) => EXT[type] || 'png'

/** Fallback: the app's first letter on a neutral tile, as SVG. */
export function letterIcon(name: string): string {
  const ch = (name.trim()[0] || '?').toUpperCase().replace(/[<>&"']/g, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#222"/><text x="32" y="42" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="28" font-weight="600" fill="#fff">${ch}</text></svg>`
}

// ---- normalising: every icon becomes a 128px PNG that sits the same way in a tile ----

/** Largest image inside an .ico file: embedded PNG as-is, 32-bit bitmap decoded to raw RGBA. */
function fromIco(buf: Buffer): { png?: Buffer; raw?: { data: Buffer; width: number; height: number } } | null {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null
  const n = buf.readUInt16LE(4)
  let best = -1, bestSize = 0
  for (let i = 0; i < n; i++) {
    const o = 6 + i * 16; if (o + 16 > buf.length) break
    const w = buf[o] || 256
    if (w > bestSize) { bestSize = w; best = o }
  }
  if (best < 0) return null
  const size = buf.readUInt32LE(best + 8), off = buf.readUInt32LE(best + 12)
  const img = buf.subarray(off, off + size)
  if (img.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { png: img }
  // BITMAPINFOHEADER: height is doubled (XOR + AND masks); only 32-bit BGRA is decoded.
  const width = img.readInt32LE(4), height = img.readInt32LE(8) / 2, bpp = img.readUInt16LE(14), hdr = img.readUInt32LE(0)
  if (bpp !== 32 || width <= 0 || height <= 0) return null
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = hdr + ((height - 1 - y) * width + x) * 4, d = (y * width + x) * 4
    data[d] = img[s + 2]; data[d + 1] = img[s + 1]; data[d + 2] = img[s]; data[d + 3] = img[s + 3]
  }
  return { raw: { data, width, height } }
}

/**
 * Make icons look like one set:
 *  - trim empty or plain-white margins around the logo;
 *  - an icon with its own background (coloured square or circle) fills the whole tile;
 *  - a bare mark is centred at a consistent size, to sit on the light tile.
 * Returns null if the image can't be read (the caller keeps the original).
 */
export async function normalizeIcon(icon: Icon): Promise<Icon | null> {
  try {
    const sharp = (await import('sharp')).default
    let input: ReturnType<typeof sharp>
    // Trust the bytes, not the label: some sites serve PNGs as image/x-icon.
    const isIco = icon.bytes.length > 4 && icon.bytes.readUInt32BE(0) === 0x00000100
    if (isIco) {
      const x = fromIco(icon.bytes); if (!x) return null
      input = x.png ? sharp(x.png) : sharp(x.raw!.data, { raw: { width: x.raw!.width, height: x.raw!.height, channels: 4 } })
    } else input = sharp(icon.bytes, { density: 300 })
    const { data, info } = await input.ensureAlpha().resize(256, 256, { fit: 'inside', withoutEnlargement: false }).raw().toBuffer({ resolveWithObject: true })
    const W = info.width, H = info.height, px = (x: number, y: number) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]] }
    const white = (p: number[]) => p[3] > 200 && p[0] > 240 && p[1] > 240 && p[2] > 240
    const empty = (p: number[]) => p[3] < 24
    // Background = what the corners are: transparent, or plain white. Anything else is a full-bleed tile.
    const corners = [px(0, 0), px(W - 1, 0), px(0, H - 1), px(W - 1, H - 1)]
    const bgWhite = corners.every(white)
    // Plain white is margin too: a white logo would be invisible on the light tile anyway, and some
    // icons put their real tile on a white plate (TikTok).
    const isBg = (p: number[]) => empty(p) || white(p)
    void bgWhite
    let x0 = W, y0 = H, x1 = -1, y1 = -1
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!isBg(px(x, y))) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    if (x1 < 0) return null
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1
    // Own background? The middle of each edge of the trimmed logo is solid, non-white colour.
    // Sample a little inside the edge: the outermost pixels are a soft, semi-transparent outline.
    const ix = Math.max(2, Math.round(cw * 0.04)), iy = Math.max(2, Math.round(ch * 0.04))
    // A real tile background is one solid colour all the way round: 12 points just inside the edges must be
    // opaque, non-white and close to their average. A logo that merely touches its edges fails this.
    const at = [0.25, 0.5, 0.75]
    const ring = at.flatMap((f) => [px(x0 + Math.round(cw * f), y0 + iy), px(x0 + Math.round(cw * f), y1 - iy), px(x0 + ix, y0 + Math.round(ch * f)), px(x1 - ix, y0 + Math.round(ch * f))])
    const avg = [0, 1, 2].map((c) => ring.reduce((a, p) => a + p[c], 0) / ring.length)
    const uniform = ring.every((p) => p[3] > 200 && !white(p) && Math.hypot(p[0] - avg[0], p[1] - avg[1], p[2] - avg[2]) < 60)
    // ...and that colour must be the icon's main colour. A thin frame (Notion's black outline around a
    // white square) is part of the logo, not a background to stretch.
    let same = 0
    if (uniform) for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const p = px(x, y); if (p[3] > 200 && Math.hypot(p[0] - avg[0], p[1] - avg[1], p[2] - avg[2]) < 60) same++ }
    const dominant = same / (Math.ceil(cw / 2) * Math.ceil(ch / 2)) >= 0.6
    const ownBg = Math.abs(cw - ch) <= Math.max(cw, ch) * 0.08 && uniform && dominant
    const cropped = sharp(data, { raw: { width: W, height: H, channels: 4 } }).extract({ left: x0, top: y0, width: cw, height: ch })
    const out = ownBg
      ? await cropped.resize(128, 128, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer()
      : await cropped.resize(84, 84, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .extend({ top: 22, bottom: 22, left: 22, right: 22, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }).toBuffer()
    return { bytes: out, type: 'image/png' }
  } catch (e) { console.error('normalizeIcon failed:', (e as Error).message); return null }
}
