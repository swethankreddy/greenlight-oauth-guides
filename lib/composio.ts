import catalogue from '@/data/composio/toolkits.json'

/**
 * How Composio connects each app, from a snapshot of Composio's toolkit catalogue (data/composio/toolkits.json:
 * date, source and method inside). Greenlight's guides matter most for "byo": OAuth toolkits where Composio has
 * no managed app, so the developer must register their own.
 */
export type Category = 'managed' | 'byo' | 'other' | 'no_auth'
export type ComposioMatch = { slug: string; name: string; category: Category; auth: string[] }

type Catalogue = { checked_at: string; counts: Record<'total' | Category, number>; toolkits: [string, string, Category, string][] }
const C = catalogue as unknown as Catalogue
export const composioCheckedAt = C.checked_at
export const composioCounts = C.counts

const bySlug = new Map(C.toolkits.map(([slug, name, category, auth]) => [slug, { slug, name, category, auth: auth ? auth.split(',') : [] }]))
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const bySquash = new Map([...bySlug.values()].map((t) => [squash(t.slug), t]))

// Greenlight slug → Composio toolkit slug, where names differ.
const ALIAS: Record<string, string> = {
  'facebook-pages-meta-graph-api': 'facebook', 'microsoft-outlook': 'outlook', onedrive: 'one_drive',
  wordpress: 'wordpress_com', x: 'twitter', 'zoho-crm': 'zoho', 'quickbooks-online': 'quickbooks',
}

export function composioFor(slug: string): ComposioMatch | null {
  const s = ALIAS[slug] ?? slug
  return bySlug.get(s) ?? bySlug.get(s.replace(/-/g, '_')) ?? bySquash.get(squash(s)) ?? null
}

/** Every Composio toolkit in one category, e.g. the bring-your-own OAuth ones. */
export function toolkitsIn(category: Category): ComposioMatch[] {
  return [...bySlug.values()].filter((t) => t.category === category)
}

/** Library coverage of Composio's bring-your-own OAuth toolkits. */
export function byoCoverage(slugs: string[]) {
  const covered = new Set(slugs.map(composioFor).filter((m): m is ComposioMatch => m?.category === 'byo').map((m) => m.slug))
  return { covered: covered.size, total: C.counts.byo }
}
