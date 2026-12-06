import { getGuide, takeBudget } from '@/lib/store'
import { getKit, saveKit, draftKit, kitMarkdown } from '@/lib/kit'

export const runtime = 'nodejs'
export const maxDuration = 120
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ slug: string }> }

/** GET: the saved kit (?format=md for Markdown). POST: draft it once from the guide and save it. */
export async function GET(req: Request, { params }: Ctx) {
  const slug = (await params).slug
  const [g, k] = await Promise.all([getGuide(slug), getKit(slug)])
  if (!g) return Response.json({ error: 'guide not found' }, { status: 404 })
  if (!k) return Response.json({ error: 'no kit yet' }, { status: 404 })
  if (new URL(req.url).searchParams.get('format') === 'md') return new Response(kitMarkdown(k, g), { headers: { 'content-type': 'text/markdown; charset=utf-8' } })
  return Response.json(k)
}

export async function POST(_: Request, { params }: Ctx) {
  const slug = (await params).slug
  const g = await getGuide(slug)
  if (!g) return Response.json({ error: 'guide not found' }, { status: 404 })
  const existing = await getKit(slug)
  if (existing && existing.guide_generated_at === g.generated_at) return Response.json(existing) // already drafted for this version
  if (!(await takeBudget('kitbudget'))) return Response.json({ error: 'Daily kit limit reached. Try again tomorrow.' }, { status: 429 })
  try {
    const k = await draftKit(g)
    await saveKit(k)
    return Response.json(k)
  } catch (e) {
    return Response.json({ error: `Could not draft the kit: ${String((e as Error).message).slice(0, 160)}` }, { status: 500 })
  }
}
