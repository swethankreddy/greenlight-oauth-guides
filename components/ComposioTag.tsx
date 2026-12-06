import { composioFor } from '@/lib/composio'

/** How Composio connects the app: the reader needs this guide most when Composio has no managed OAuth app. */
export default function ComposioTag({ slug }: { slug: string }) {
  const m = composioFor(slug)
  if (m?.category === 'byo') return <span className="ctag byo" title="Composio has no managed OAuth app for this toolkit: you bring your own">needs own app</span>
  if (m?.category === 'managed') return <span className="ctag managed" title="Composio has a managed OAuth app for this toolkit">Composio-managed</span>
  return null
}

