import { generate } from '@/lib/pipeline'
import { takeBudget, getGuide, slugify, saveRun, type RunLog } from '@/lib/store'

export const runtime = 'nodejs'
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const { app, fresh } = (await req.json().catch(() => ({}))) as { app?: string; fresh?: boolean }
  const input = (app || '').trim().slice(0, 120)
  if (input.length < 2) return Response.json({ error: 'Type an app name or website.' }, { status: 400 })
  // Reuse a library guide, or a live guide from the last 7 days, unless the user asked for a fresh run.
  // Saves money and makes repeat clicks instant. (A library guide always wins on /g/<slug> anyway.)
  const existing = await getGuide(slugify(input))
  if (existing && !fresh && (existing.mode === 'library' || Date.now() - Date.parse(existing.generated_at) < 7 * 864e5))
    return Response.json({ cached: existing.slug, generated_at: existing.generated_at, mode: existing.mode })
  if (!(await takeBudget())) return Response.json({ error: 'Daily generation limit reached for this demo. Browse the library, or try again tomorrow.' }, { status: 429 })
  const enc = new TextEncoder()
  const stream = new ReadableStream({
    async start(ctrl) {
      const ping = setInterval(() => ctrl.enqueue(enc.encode('{"type":"ping"}\n')), 10000)
      // Record the timeline as it streams, so the run can be replayed later.
      const t0 = Date.now(); const events: RunLog['events'] = []
      try {
        for await (const e of generate(input)) {
          ctrl.enqueue(enc.encode(JSON.stringify(e) + '\n'))
          events.push({ t: Date.now() - t0, e })
          if (e.type === 'guide') await saveRun({ slug: e.slug, input, recorded_at: new Date().toISOString(), events }).catch(() => {})
        }
      }
      finally { clearInterval(ping); ctrl.close() }
    },
  })
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
}
