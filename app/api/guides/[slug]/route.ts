import { composioFor, composioCheckedAt } from '@/lib/composio'
import { composioText } from '@/components/ComposioNote'
import { getGuide } from '@/lib/store'
import { toMarkdown } from '@/lib/markdown'
import { kindOf, allItems } from '@/lib/evidence'
export const runtime = 'nodejs'
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const g = await getGuide((await params).slug)
  if (!g) return Response.json({ error: 'not found' }, { status: 404 })
  const url = new URL(req.url)
  if (url.searchParams.get('format') === 'md') return new Response(toMarkdown(g, url.origin, (() => { const c = composioText(g.app_name, g.company, composioFor(g.slug)); return `${c.lead} ${c.rest} (Composio toolkit catalogue, checked ${composioCheckedAt})` })()), { headers: { 'content-type': 'text/markdown; charset=utf-8' } })
  // JSON includes the computed label for every statement, so agents don't have to re-derive it.
  const labelled = { ...g, labels: allItems(g).map(({ where, item }) => ({ where, text: item.text, ev: item.ev, kind: kindOf(item, g) })) }
  return Response.json(labelled)
}
