import { getRun, committedRuns } from '@/lib/store'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** A run recording. ?fallback=1: if this app has none, return a committed recording of another app. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug
  let run = await getRun(slug)
  if (!run && new URL(req.url).searchParams.get('fallback') === '1') {
    const pool = await committedRuns()
    if (pool.length) run = await getRun(pool[0])
  }
  if (!run) return Response.json({ error: 'no recording' }, { status: 404 })
  return Response.json(run)
}
