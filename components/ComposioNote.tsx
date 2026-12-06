import type { ComposioMatch } from '@/lib/composio'

const AUTH: Record<string, string> = { API_KEY: 'an API key', BEARER_TOKEN: 'a bearer token', BASIC: 'a username and password', BASIC_WITH_JWT: 'a username and password', DCR_OAUTH: 'OAuth dynamic client registration', SERVICE_ACCOUNT: 'a service account', NO_AUTH: 'no sign-in' }
const how = (auth: string[]) => auth.map((a) => AUTH[a]).filter(Boolean)[0] || 'another method'

/** One plain sentence on how Composio connects this app, and so whether the reader needs this guide. Also used in Markdown. */
export function composioText(app: string, company: string, m: ComposioMatch | null): { lead: string; rest: string; kind: 'managed' | 'byo' | 'other' | 'none' } {
  if (!m) return { kind: 'none', lead: `${app} isn’t in Composio’s toolkit catalogue.`, rest: 'Connecting it through Composio means building a custom integration with your own OAuth app, as this guide describes.' }
  if (m.category === 'managed') return { kind: 'managed', lead: `Composio has a managed OAuth app for ${app}.`, rest: 'You can connect through it without registering an app yourself. You need this guide when you want your own name on the consent screen, need scopes it doesn’t request, or have outgrown its shared limits.' }
  if (m.category === 'byo') return { kind: 'byo', lead: `Composio has no managed OAuth app for ${app}.`, rest: `To connect it, you register your own app with ${company || app} and add its client ID and secret to Composio. This guide covers that.` }
  return { kind: 'other', lead: `Composio connects ${app} with ${how(m.auth)}, not an OAuth app.`, rest: 'You need this guide only if you build your own OAuth integration.' }
}

export default function ComposioNote({ app, company, match, checkedAt }: { app: string; company: string; match: ComposioMatch | null; checkedAt: string }) {
  const t = composioText(app, company, match)
  return (
    <div className={`cnote ${t.kind}`}>
      <p><b>{t.lead}</b> {t.rest}</p>
      <span className="muted small">From Composio’s toolkit catalogue, checked {checkedAt}{match ? <> · toolkit <code>{match.slug}</code></> : null}</span>
    </div>
  )
}
