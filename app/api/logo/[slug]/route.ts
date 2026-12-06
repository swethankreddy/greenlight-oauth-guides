import { getGuide } from '@/lib/store'
import { committedIcon, cachedIcon, cacheIcon, findIcon, homepageFor, letterIcon, normalizeIcon } from '@/lib/logo'

export const runtime = 'nodejs'
export const maxDuration = 30

const img = (bytes: Buffer | string, type: string, maxAge = 86400) =>
  new Response(typeof bytes === 'string' ? bytes : new Uint8Array(bytes), { headers: { 'content-type': type, 'cache-control': `public, max-age=${maxAge}, s-maxage=${maxAge * 7}`, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } })

/** An app's icon: committed file, else cached, else fetched once from the app's own site, else its letter. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug
  const name = new URL(req.url).searchParams.get('name') || slug
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return img(letterIcon(name), 'image/svg+xml')
  const fixed = await committedIcon(slug)
  if (fixed) return img(fixed.bytes, fixed.type, 604800)
  const cached = await cachedIcon(slug)
  if (cached && cached !== 'none') return img(cached.bytes, cached.type)
  const g = cached === 'none' ? null : await getGuide(slug)
  if (g) {
    const raw = await findIcon(homepageFor(g))
    const found = raw ? (await normalizeIcon(raw)) ?? raw : null
    await cacheIcon(slug, found)
    if (found) return img(found.bytes, found.type)
  }
  // No guide yet (a live run in progress): don't let browsers keep the letter for long.
  return img(letterIcon(g?.app_name || name), 'image/svg+xml', g ? 3600 : 60)
}
