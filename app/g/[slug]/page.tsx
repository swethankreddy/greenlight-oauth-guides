import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import GuideView from '@/components/GuideView'
import { getGuide, getRun } from '@/lib/store'
import { composioFor, composioCheckedAt } from '@/lib/composio'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = await getGuide((await params).slug)
  return g ? { title: `${g.app_name} OAuth app guide · Greenlight`, description: g.one_liner } : { title: 'Guide not found' }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug
  const [g, run] = await Promise.all([getGuide(slug), getRun(slug)])
  if (!g) notFound()
  // Only offer the replay if the recording is of this very guide version.
  const hasRun = !!run && run.events.some((x) => (x.e as { type?: string }).type === 'guide') && Math.abs(Date.parse(run.recorded_at) - Date.parse(g.generated_at)) < 10 * 60 * 1000
  return <main><GuideView g={g} hasRun={hasRun} composio={composioFor(g.slug)} composioCheckedAt={composioCheckedAt} /></main>
}
