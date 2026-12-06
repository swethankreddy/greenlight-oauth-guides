import { libraryGuides } from '@/lib/store'
import { sweep, watchList } from '@/lib/monitor'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/** Daily source sweep (vercel.json cron). Public pages only, no model calls; one sweep at a time. */
export async function GET(req: Request) {
  if (process.env.CRON_SECRET && req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return new Response('unauthorized', { status: 401 })
  if (process.env.UPSTASH_REDIS_REST_URL) {
    const { Redis } = await import('@upstash/redis')
    const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
    if (!(await r.set('mon:lock', 1, { nx: true, ex: 600 }))) return Response.json({ skipped: 'a sweep ran in the last 10 minutes' })
  }
  const watch = watchList(await libraryGuides())
  const s = await sweep([...watch.keys()], 240_000)
  return Response.json({ ...s.last_sweep, watched: watch.size })
}
