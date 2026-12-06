import { promises as fs } from 'fs'
import path from 'path'
import Link from 'next/link'
import { libraryGuides } from '@/lib/store'
import { tally, headlineDoubt } from '@/lib/evidence'
import { loadState, watchList, drift } from '@/lib/monitor'
import { listReports } from '@/lib/reports'
import { composioFor, composioCounts, composioCheckedAt, toolkitsIn } from '@/lib/composio'
import type { Guide } from '@/lib/schema'

export const metadata = { title: 'Ops · Greenlight' }
export const dynamic = 'force-dynamic'

/**
 * The supply view: how many OAuth apps have a usable guide, how healthy those guides are, and how the pipeline
 * that makes them performs. Computed from committed data (library guides, recorded runs, the eval
 * results, the Composio catalogue snapshot). Nothing here calls a model.
 */

// Health rules. Kept here, in one place, and printed on the page so the bar is explicit.
const RULES = { minOfficial: 3, maxBroken: 3, maxUncertain: 0.25, maxAgeDays: 30 }

type Flags = { changed: Set<string>; dead: Set<string>; reported: Map<string, number> }

function health(g: Guide, now: number, f: Flags) {
  const official = g.sources.filter((s) => s.ok && s.official !== false).length
  const dead = g.sources.filter((s) => !s.ok && (s.status === 404 || s.status === 410)).length
  const blocked = g.sources.filter((s) => !s.ok && [401, 403, 429].includes(s.status ?? 0)).length
  const t = tally(g)
  const total = t.tested + t.sourced + t.uncertain
  const uncertain = total ? t.uncertain / total : 0
  const age = Math.floor((now - Date.parse(g.generated_at)) / 86_400_000)
  const reasons = [
    official < RULES.minOfficial && `${official} official source${official === 1 ? '' : 's'}`,
    dead + blocked >= RULES.maxBroken && `${dead + blocked} dead or blocked sources`,
    uncertain > RULES.maxUncertain && `${Math.round(uncertain * 100)}% uncertain`,
    age > RULES.maxAgeDays && `${age} days old`,
    headlineDoubt(g) && 'headline unconfirmed',
    f.changed.has(g.slug) && 'a source changed since it was written',
    f.dead.has(g.slug) && 'a cited page stopped loading',
    f.reported.has(g.slug) && `${f.reported.get(g.slug)} reader report${f.reported.get(g.slug) === 1 ? '' : 's'}`,
  ].filter(Boolean) as string[]
  return { official, dead, blocked, uncertain, age, reasons, t }
}

// Portal drift found by signed-in walks (data/walks): what the real portal showed that docs and older guides did not.
const DRIFT: [string, string, string][] = [
  ['gmail', 'Gmail', '"OAuth consent screen" is now Google Auth Platform; Testing mode is capped at 100 users over the app\'s lifetime; http redirects are rejected once a sensitive scope is added.'],
  ['slack', 'Slack', 'App creation is a 4-step wizard (scopes before the app exists); settings moved to app.slack.com/app-settings; public distribution requires HTTPS redirects.'],
  ['notion', 'Notion', 'Integrations are now "Developer connections"; permissions are capability checkboxes; non-localhost http redirects are rewritten to https.'],
]

async function runDurations() {
  const dir = path.join(process.cwd(), 'data', 'runs')
  try {
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'))
    return await Promise.all(files.map(async (f) => {
      const r = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))
      return { app: r.input as string, s: Math.round((r.events.at(-1)?.t ?? 0) / 1000) }
    }))
  } catch { return [] }
}

async function walkCount() {
  try { return (await fs.readdir(path.join(process.cwd(), 'data', 'walks'))).filter((f) => f.endsWith('.json')).length } catch { return 0 }
}
const result = async (name: string) => {
  try { return JSON.parse(await fs.readFile(path.join(process.cwd(), 'data', 'evals', 'results', name), 'utf8')) } catch { return null }
}
const day = (iso?: string) => (iso ? iso.slice(0, 10) : 'n/a')

export default async function Ops() {
  const now = Date.now()
  const lib = (await libraryGuides()).sort((a, b) => a.app_name.localeCompare(b.app_name))
  const [monState, reports, ev, facts, walks] = await Promise.all([loadState(), listReports(), result('checker-full-page.json'), result('key-facts.json'), walkCount()])
  const mon = drift(monState, watchList(lib))
  const reported = new Map<string, number>()
  for (const r of reports) reported.set(r.slug, (reported.get(r.slug) ?? 0) + 1)
  const flags: Flags = { changed: new Set(mon.changed.flatMap((c) => c.guides.map((x) => x.slug))), dead: new Set(mon.dead.flatMap((c) => c.guides.map((x) => x.slug))), reported }
  const rows = lib.map((g) => ({ g, h: health(g, now, flags), c: composioFor(g.slug) }))
    .sort((a, b) => Number(b.h.reasons.length > 0) - Number(a.h.reasons.length > 0) || a.g.app_name.localeCompare(b.g.app_name))
  const byo = toolkitsIn('byo')
  const coveredByo = new Set(rows.filter((r) => r.c?.category === 'byo').map((r) => r.c!.slug))
  const managed = rows.filter((r) => r.c?.category === 'managed').length
  const attention = rows.filter((r) => r.h.reasons.length)
  const totals = rows.reduce((a, r) => ({ tested: a.tested + r.h.t.tested, sourced: a.sourced + r.h.t.sourced, uncertain: a.uncertain + r.h.t.uncertain }), { tested: 0, sourced: 0, uncertain: 0 })
  const allStatements = totals.tested + totals.sourced + totals.uncertain
  const downgraded = lib.reduce((a, g) => a + (g.checks.downgraded || 0), 0)
  const diff = [1, 2, 3, 4, 5].map((d) => lib.filter((g) => g.difficulty === d).length)
  const runs = await runDurations()
  const cap = Number(process.env.MAX_GENERATIONS_PER_DAY ?? 15)
  const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`
  const uncovered = byo.filter((t) => !coveredByo.has(t.slug))
  // North Star for supply: bring-your-own toolkits whose guide passes every health rule.
  const healthyByo = new Set(rows.filter((r) => r.c?.category === 'byo' && !r.h.reasons.length).map((r) => r.c!.slug))
  // Queue, from data in this repo: OAuth-only toolkits first (customers have no API-key fallback), then by provider
  // family (one family guide could cover several). Demand (Composio usage) would come first, but isn't public.
  const oauthOnly = (t: { auth: string[] }) => t.auth.every((a) => a === 'OAUTH2' || a === 'S2S_OAUTH2')
  const family = (t: { slug: string }) => t.slug.split(/[_-]/)[0]
  const famSize = new Map<string, number>()
  for (const t of uncovered) famSize.set(family(t), (famSize.get(family(t)) ?? 0) + 1)
  const families = [...famSize].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1])
  const queue = uncovered.filter((t) => (famSize.get(family(t)) ?? 0) < 3).sort((a, b) => Number(oauthOnly(b)) - Number(oauthOnly(a)) || a.name.localeCompare(b.name))
  const oauthOnlyCount = uncovered.filter(oauthOnly).length

  return (
    <main className="wrap ops" style={{ paddingTop: 56, paddingBottom: 80 }}>
      <h1 style={{ fontSize: 'clamp(30px,4vw,44px)' }}>Supply, health of supply, pipeline.</h1>
      <p className="lead" style={{ marginTop: 14, maxWidth: 760 }}>The operating view behind the guides: how many OAuth apps have a usable setup guide, whether those guides are still healthy, and how the pipeline that makes them performs. Computed from committed data on every load. Nothing here calls a model.</p>

      <div className="ns" role="group" aria-label="North Star">
        <span className="label">North Star · supply that works</span>
        <div className="ns-v">{healthyByo.size} <span>/ {composioCounts.byo}</span></div>
        <p>bring-your-own OAuth toolkits with a guide that passes every health rule below. It moves up with new guides and down when a guide goes stale, so it measures toolkits live and their quality together. Inputs: guides added, health pass rate, uncertain share, key facts kept, and days from a monitor flag to a fixed guide (not tracked yet).</p>
      </div>

      <h2 className="ops-h">Supply</h2>
      <div className="tiles">
        <div className="tile"><span className="label">Guides in the library</span><div className="v">{lib.length}</div><p className="muted small">{lib.filter((g) => g.human_review).length} spot-checked by a person</p></div>
        <div className="tile"><span className="label">Bring-your-own OAuth covered</span><div className="v">{coveredByo.size} / {composioCounts.byo}</div><p className="muted small">Composio toolkits with no managed app</p></div>
        <div className="tile"><span className="label">Composio-managed apps covered</span><div className="v">{managed}</div><p className="muted small">of {composioCounts.managed} managed OAuth toolkits</p></div>
        <div className="tile"><span className="label">Difficulty mix (1→5)</span><div className="v">{diff.join(' · ')}</div><p className="muted small">guides per difficulty level</p></div>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>Composio catalogue snapshot from {composioCheckedAt.slice(0, 10)}: {composioCounts.total.toLocaleString()} toolkits, {composioCounts.managed} OAuth with a managed app, {composioCounts.byo} OAuth where the customer brings their own. The supply gap that matters is the second number: {uncovered.length} bring-your-own toolkits have no guide yet.</p>

      <h2 className="ops-h">Health of supply</h2>
      <div className="tiles">
        <div className="tile"><span className="label">Guides needing attention</span><div className="v">{attention.length} / {lib.length}</div><p className="muted small">by the rules below</p></div>
        <div className="tile"><span className="label">Dead / blocked sources</span><div className="v">{rows.reduce((a, r) => a + r.h.dead, 0)} / {rows.reduce((a, r) => a + r.h.blocked, 0)}</div><p className="muted small">404/410 when the guide was written / refused automated reading (401, 403, 429); not re-checked, see the monitor</p></div>
        <div className="tile"><span className="label">Signed-in walks</span><div className="v">{walks}</div><p className="muted small">portals walked with a test account</p></div>
        <div className="tile"><span className="label">Oldest guide</span><div className="v">{Math.max(...rows.map((r) => r.h.age))} days</div><p className="muted small">re-check after {RULES.maxAgeDays}</p></div>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}><b>A guide needs attention</b> if it has fewer than {RULES.minOfficial} readable official sources, {RULES.maxBroken} or more dead or blocked sources, more than {RULES.maxUncertain * 100}% uncertain statements, or is older than {RULES.maxAgeDays} days; if the claim its headline rests on is uncertain; if the monitor sees a cited page change or stop loading; or if a reader reports a problem.</p>

      <h3 className="ops-h3">Source monitor <span className="muted small" style={{ fontWeight: 400 }}>· automated, daily</span></h3>
      <div className="tiles">
        <div className="tile"><span className="label">Official pages watched</span><div className="v">{mon.checked} / {mon.watched}</div><p className="muted small">every readable official page the library cites</p></div>
        <div className="tile"><span className="label">Last sweep</span><div className="v">{day(monState.last_sweep?.at)}</div><p className="muted small">{monState.last_sweep ? `${monState.last_sweep.checked} pages in ${Math.round(monState.last_sweep.ms / 1000)} s` : 'not run yet'}; baseline since {day(mon.baseline)}, so &ldquo;0 changed&rdquo; means little until it has run for a while</p></div>
        <div className="tile"><span className="label">Changed since written</span><div className="v">{mon.changed.length}</div><p className="muted small">pages that changed after the guide citing them</p></div>
        <div className="tile"><span className="label">Stopped loading</span><div className="v">{mon.dead.length}</div><p className="muted small">failed two checks in a row</p></div>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>A cron job re-reads each page every morning (plain fetch, no model, no login) and compares it paragraph by paragraph. Under 2% of paragraphs changed counts as noise (dates, counters). The first test flagged four Shopify pages as almost entirely rewritten: shopify.dev sends Markdown to bots and HTML to browsers, and switched between the two. A format switch now starts a new baseline instead of an alert, and three back-to-back sweeps then flagged 0 of 301 pages. Changes are measured from the baseline date, so older drift shows up only through the signed-in walks below.</p>
      {(mon.changed.length > 0 || mon.dead.length > 0) && <div className="tscroll" style={{ marginTop: 12 }}><table className="libt ops-t">
        <thead><tr><th>Page</th><th>Guides</th><th>What happened</th></tr></thead>
        <tbody>
          {mon.dead.map((d) => <tr key={d.url}><td className="small"><a href={d.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline', overflowWrap: 'anywhere' }}>{d.url.replace(/^https?:\/\//, '')}</a></td><td>{d.guides.map((x) => <Link key={x.slug} href={`/g/${x.slug}#ev-${x.id}`} style={{ marginRight: 8 }}>{x.slug}</Link>)}</td><td><span className="chip uncertain">{d.status || 'no response'}</span> since {day(d.since)}</td></tr>)}
          {mon.changed.map((c) => <tr key={c.url}><td className="small"><a href={c.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline', overflowWrap: 'anywhere' }}>{c.url.replace(/^https?:\/\//, '')}</a></td><td>{c.guides.map((x) => <Link key={x.slug} href={`/g/${x.slug}#ev-${x.id}`} style={{ marginRight: 8 }}>{x.slug}</Link>)}</td><td><span className="chip uncertain">{Math.round(c.change * 100)}% changed</span> {day(c.at)}<div className="muted small" style={{ marginTop: 4 }}>New: “{c.sample}”</div></td></tr>)}
        </tbody>
      </table></div>}

      <h3 className="ops-h3">Portal drift found by signed-in walks</h3>
      <div className="tscroll"><table className="prose-t"><tbody>
        {DRIFT.map(([slug, name, text]) => <tr key={slug}><th><Link href={`/g/${slug}#ev-A3`} style={{ textDecoration: 'underline' }}>{name}</Link></th><td>{text}</td></tr>)}
      </tbody></table></div>

      <h3 className="ops-h3">Every guide <span className="muted small" style={{ fontWeight: 400 }}>· needing attention first</span></h3>
      <div className="tscroll"><table className="libt ops-t">
        <thead><tr><th>App</th><th>Composio</th><th>Official sources</th><th>Dead / blocked</th><th>Uncertain</th><th>Age</th><th>Status</th></tr></thead>
        <tbody>{rows.map(({ g, h, c }) => (
          <tr key={g.slug}>
            <td><Link href={`/g/${g.slug}`}><b>{g.app_name}</b></Link></td>
            <td className="small">{c ? (c.category === 'byo' ? 'bring your own' : c.category === 'managed' ? 'managed' : c.category.replace('_', ' ')) : '—'}</td>
            <td>{h.official}</td>
            <td>{h.dead} / {h.blocked}</td>
            <td>{Math.round(h.uncertain * 100)}%</td>
            <td>{h.age}d</td>
            <td>{h.reasons.length ? <span className="chip uncertain" title={h.reasons.join(', ')}>attention: {h.reasons[0]}</span> : <span className="chip tested">healthy</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>

      <h2 className="ops-h">Pipeline</h2>
      <div className="tiles">
        <div className="tile"><span className="label">Time per guide</span><div className="v">{runs.length ? `${Math.min(...runs.map((r) => r.s))}–${Math.max(...runs.map((r) => r.s))} s` : 'n/a'}</div><p className="muted small">measured, n={runs.length} recorded runs ({runs.map((r) => r.app).join(', ')})</p></div>
        <div className="tile"><span className="label">Cost per guide</span><div className="v">≈ $0.10</div><p className="muted small">estimate, not metered; live runs capped at {cap} a day</p></div>
        <div className="tile"><span className="label">Checker quality bar</span><div className="v">{ev ? ev.false_claims_caught.split(' ')[0] : 'n/a'}</div><p className="muted small">false claims caught; {ev ? ev.true_claims_wrongly_downgraded.split(' ')[0] : 'n/a'} true ones wrongly downgraded (<code>npm run eval</code>)</p></div>
        <div className="tile"><span className="label">Key facts kept</span><div className="v">{facts ? `${facts.stated} / ${facts.total}` : 'n/a'}</div><p className="muted small">{facts ? `facts a person verified that the spot-checked guides still state; ${facts.missing} missing, ${facts.contradicted} contradicted (` : '('}<code>npm run eval:facts</code>{facts ? `, ${day(facts.run_at)})` : ')'}</p></div>
      </div>
      <div className="tiles" style={{ marginTop: 12 }}>
        <div className="tile"><span className="label">Tested</span><div className="v">{totals.tested}</div><p className="muted small">{pct(totals.tested, allStatements)} of statements: the browser saw it</p></div>
        <div className="tile"><span className="label">Sourced</span><div className="v">{totals.sourced}</div><p className="muted small">{pct(totals.sourced, allStatements)}: a page we read supports it</p></div>
        <div className="tile"><span className="label">Uncertain</span><div className="v">{totals.uncertain}</div><p className="muted small">{pct(totals.uncertain, allStatements)}: no or weak evidence</p></div>
        <div className="tile"><span className="label">Downgraded by the checker</span><div className="v">{downgraded}</div><p className="muted small">claims the writer made that its own sources didn't support</p></div>
      </div>

      {facts && facts.missing + facts.contradicted > 0 && <>
        <h3 className="ops-h3">Key facts a guide no longer states</h3>
        <div className="tscroll"><table className="prose-t"><tbody>
          {facts.apps.flatMap((a: { slug: string; facts: { id: string; fact: string; verdict: string; basis: string }[] }) => a.facts.filter((f) => f.verdict !== 'stated').map((f) => (
            <tr key={f.id}><th><Link href={`/g/${a.slug}`} style={{ textDecoration: 'underline' }}>{a.slug}</Link></th><td>{f.fact} <span className="chip uncertain">{f.verdict}</span><div className="muted small" style={{ marginTop: 4 }}>Verified by: {f.basis}</div></td></tr>
          )))}
        </tbody></table></div>
      </>}

      <h2 className="ops-h" id="reports">Reader reports</h2>
      {reports.length ? <div className="tscroll"><table className="libt ops-t">
        <thead><tr><th>Guide</th><th>What&apos;s wrong</th><th>When</th></tr></thead>
        <tbody>{reports.slice(0, 30).map((r, i) => <tr key={i}><td><Link href={`/g/${r.slug}`}><b>{r.slug}</b></Link></td><td>{r.kind}</td><td className="small">{day(r.at)}</td></tr>)}</tbody>
      </table></div> : <p className="muted small">None yet. Every guide has a &ldquo;Report a problem&rdquo; button; a report puts the guide on the attention list above.</p>}
      <p className="muted small" style={{ marginTop: 10 }}>Only the kind of problem is shown here. Details are anonymous free text, so they are kept private and read by the maintainer.</p>

      <h2 className="ops-h">What runs by hand today, and what&apos;s automated</h2>
      <div className="tscroll"><table className="prose-t"><tbody>
        <tr><th>Automated</th><td>Identify the app, research, read and repair sources, try the public portal, write, fact-check, label, draft the setup kit: about a minute per app, from a single input. Every morning, re-read the {mon.watched} cited official pages and flag guides whose sources changed or died.</td></tr>
        <tr><th>By hand, for now</th><td>Signing in to developer portals and approving each step of a signed-in walk (credentials and legal terms stay with a person), spot-checking claims by exact quote (which then become key facts the eval holds guides to), reading reader reports, deciding which apps to add next.</td></tr>
        <tr><th>Next to automate</th><td>When the monitor flags a guide, regenerate it and run the key-fact eval before the new version replaces the old one, so a fix never drops a verified fact. Then re-run walks on a schedule.</td></tr>
      </tbody></table></div>

      <h3 className="ops-h3">Next in the queue</h3>
      <p className="muted small">{uncovered.length} bring-your-own OAuth toolkits have no guide. Ordered by what this repo knows: {oauthOnlyCount} are OAuth-only (customers have no API-key fallback), and provider families can share one guide. Reach (how many Composio customers want each toolkit) should come first, but that data isn&apos;t public.</p>
      <p className="small" style={{ marginTop: 10 }}><b>Provider families:</b> {families.map(([f, n]) => `${f[0].toUpperCase() + f.slice(1)} ×${n}`).join(' · ')} <span className="muted">({families.reduce((a, [, n]) => a + n, 0)} toolkits, one family guide plus per-product differences)</span></p>
      <p className="small" style={{ marginTop: 8, lineHeight: 1.8 }}><b>Then, OAuth-only first:</b> {queue.slice(0, 24).map((t) => t.name).join(' · ')} …</p>
    </main>
  )
}
