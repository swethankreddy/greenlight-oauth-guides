import { getGuide } from '@/lib/store'
import { addReport, REPORT_KINDS, type ReportKind } from '@/lib/reports'

export async function POST(req: Request) {
  const b = await req.json().catch(() => null) as { slug?: unknown; kind?: unknown; detail?: unknown } | null
  const slug = typeof b?.slug === 'string' ? b.slug : ''
  const kind = REPORT_KINDS.find((k) => k === b?.kind) as ReportKind | undefined
  const detail = typeof b?.detail === 'string' ? b.detail.trim().slice(0, 1000) : ''
  if (!/^[a-z0-9-]{1,48}$/.test(slug) || !kind) return Response.json({ error: 'Pick what is wrong.' }, { status: 400 })
  if (!(await getGuide(slug))) return Response.json({ error: 'No such guide.' }, { status: 404 })
  const sender = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local'
  const ok = await addReport({ slug, kind, detail, at: new Date().toISOString() }, sender)
  if (!ok) return Response.json({ error: 'Too many reports today. Thank you, we have plenty to go on.' }, { status: 429 })
  return Response.json({ ok: true })
}
