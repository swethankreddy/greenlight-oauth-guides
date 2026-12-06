'use client'
import { useEffect, useState } from 'react'
import type { Guide, Item, Kind } from '@/lib/schema'
import { kindOf, tally, headlineDoubt } from '@/lib/evidence'
import { handsOn, waitText, toMarkdown } from '@/lib/markdown'
import KitView from './KitView'
import ReportButton from './ReportButton'
import Icon from './Icon'
import AppIcon from './AppIcon'
import ComposioNote, { composioText } from './ComposioNote'
import type { ComposioMatch } from '@/lib/composio'
import { decodeEntities, unreadableReason, isAppPage } from '@/lib/text'

const KIND_HELP: Record<Kind, string> = {
  tested: 'Seen in a real browser attempt',
  sourced: 'Stated in a page we fetched and read',
  uncertain: 'Unverified, conflicting, or inferred',
}

export function Diff({ n }: { n: number }) {
  const d = Math.max(1, Math.min(5, Math.round(n)))
  return <span className={`diff d${d}`} title={`${d} / 5`}>{[1, 2, 3, 4, 5].map((i) => <i key={i} />)}</span>
}

export default function GuideView({ g, hasRun = false, composio = null, composioCheckedAt = '' }: { g: Guide; hasRun?: boolean; composio?: ComposioMatch | null; composioCheckedAt?: string }) {
  const [f, setF] = useState<'all' | Kind>('all')
  const [copied, setCopied] = useState('')
  const t = tally(g)
  const doubt = headlineDoubt(g)
  // Arrived from a search that matched an existing guide (LiveRun redirects with ?reused=1): say so.
  const [reused, setReused] = useState(false)
  useEffect(() => { setReused(new URLSearchParams(location.search).has('reused')) }, [])
  const total = t.tested + t.sourced + t.uncertain || 1
  const title = (id: string) => (g.sources.find((s) => s.id === id)?.title && decodeEntities(g.sources.find((s) => s.id === id)!.title)) || g.attempts.find((a) => a.id === id)?.observation.slice(0, 120) || id

  const Chip = ({ it }: { it: Item }) => {
    const k = kindOf(it, g)
    const thirdParty = k === 'sourced' && it.ev.filter((id) => id.startsWith('S')).every((id) => g.sources.find((s) => s.id === id)?.official === false)
    return (
      <span className={`chip ${k}`} title={thirdParty ? 'Only third-party pages support this' : KIND_HELP[k]}>
        {k}{thirdParty && ' · 3rd-party'}{it.ev.map((id) => <a key={id} href={`#ev-${id}`} title={title(id)}>{id}</a>)}
      </span>
    )
  }
  const shown = (it: Item) => f === 'all' || kindOf(it, g) === f
  const copy = async (what: 'link' | 'md') => {
    const c = composioCheckedAt ? composioText(g.app_name, g.company, composio) : null
    const text = what === 'link' ? `${location.origin}/g/${g.slug}` : toMarkdown(g, location.origin, c ? `${c.lead} ${c.rest} (Composio toolkit catalogue, checked ${composioCheckedAt})` : undefined)
    await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1600)
  }

  return (
    <div className="narrow">
      <header className="g-head">
        <div>
          <div className="g-title"><AppIcon slug={g.slug} name={g.app_name} size={56} /><h1>{g.app_name} <span className="h1-sub">OAuth app setup</span></h1></div>
          <div className="sub">
            <span>{g.company}</span><span>·</span><span>{g.band}</span><span>·</span>
            <span>{g.mode === 'library' ? (g.human_review ? 'Library guide' : 'Library guide · auto-generated, not spot-checked') : 'Generated live'} {g.generated_at.slice(0, 10)}</span>
            {g.human_review && <><span>·</span><span className="chip tested">spot-checked</span></>}
          </div>
        </div>
        <div className="g-actions">
          <button className="btn ghost sm" onClick={() => copy('link')}>{copied === 'link' ? 'Copied' : 'Copy link'}</button>
          <button className="btn ghost sm" onClick={() => copy('md')}>{copied === 'md' ? 'Copied' : 'Copy as Markdown'}</button>
          <a className="btn ghost sm" href={`/api/guides/${g.slug}?format=md`} target="_blank" rel="noreferrer" title="Plain Markdown, for coding agents">Markdown</a>
          <a className="btn ghost sm" href={`/api/guides/${g.slug}?format=json`} target="_blank" rel="noreferrer">JSON</a>
          {hasRun && <a className="btn ghost sm" href={`/generate?replay=${g.slug}`} title="Replay the recorded run that produced this guide"><Icon name="play" size={12} />Watch how it was made</a>}
          {!g.human_review && <a className="btn ghost sm" href={`/generate?app=${encodeURIComponent(g.input || g.app_name)}&fresh=1`} title="Run the agent again with today's docs">Regenerate</a>}
        </div>
      </header>

      {reused && <div className="reused" role="status">This app already had a guide, so no new run was needed (made {g.generated_at.slice(0, 10)}).{!g.human_review && <> <a href={`/generate?app=${encodeURIComponent(g.input || g.app_name)}&fresh=1`}>Regenerate with today&apos;s docs</a></>}</div>}
      <p className="oneliner">{g.one_liner}</p>
      {composioCheckedAt && <ComposioNote app={g.app_name} company={g.company} match={composio} checkedAt={composioCheckedAt} />}
      {doubt && <div className="doubt" role="note"><span className="chip uncertain">headline unconfirmed</span> {doubt} Treat the difficulty and wait as a best guess, and check the cited pages before planning around them.</div>}
      <div className="tiles">
        <div className="tile"><span className="label">Difficulty</span><div className="v" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{g.difficulty}/5 <Diff n={g.difficulty} /></div></div>
        <div className="tile"><span className="label">Your hands-on time</span><div className="v">{handsOn(g)}</div></div>
        <div className="tile"><span className="label">Waiting on provider</span><div className="v">{waitText(g)}</div><div style={{ marginTop: 6 }}><Chip it={g.wait_basis} /></div></div>
        <div className="tile next"><span className="label">Do this first</span><div className="v">{g.next_step}</div></div>
      </div>

      <div className="tally">
        <span className="label">Evidence</span>
        <div className="tally-bar"><i style={{ width: `${(t.tested / total) * 100}%` }} /><i style={{ width: `${(t.sourced / total) * 100}%` }} /><i style={{ width: `${(t.uncertain / total) * 100}%` }} /></div>
        <span className="small"><span style={{ color: 'var(--ok)' }}>{t.tested} tested</span> · <span style={{ color: '#a9adff' }}>{t.sourced} sourced</span> · <span style={{ color: 'var(--warn)' }}>{t.uncertain} uncertain</span></span>
        <div className="seg">{(['all', 'tested', 'sourced', 'uncertain'] as const).map((k) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{k}</button>)}</div>
      </div>

      {g.tiers?.length > 0 && <section className="g-sec">
        <h2>Depends on what your agent does</h2>
        <div className="tiers">{g.tiers.map((t, i) => (
          <div key={i} className={'tier' + (t.use_case === g.headline_tier ? ' head' : '') + (shown(t) ? '' : ' dim')}>
            <span className={`acc ${t.access.split(' ')[0]}`}>{t.access}</span>
            <div><h3>{t.use_case}{t.use_case === g.headline_tier && <span className="this">this guide</span>}</h3><code>{t.scopes}</code><p>{t.text} <Chip it={t} /></p></div>
          </div>
        ))}</div>
      </section>}

      <section className="g-sec">
        <h2>Steps{g.headline_tier && <span className="muted small" style={{ fontWeight: 400, marginLeft: 10 }}>for: {g.headline_tier}</span>}</h2>
        <div className="steps">{g.steps.map((s, i) => (
          <div key={i} className={'step' + (shown(s) ? '' : ' dim')}>
            <span className="n">{i + 1}</span>
            <div><h3>{s.title} {s.minutes > 0 && <span className="muted small" style={{ fontWeight: 400 }}>· ~{s.minutes} min</span>}</h3><p>{s.text} <Chip it={s} /></p></div>
            <span className={`owner ${s.owner}`}>{s.owner === 'agent' ? 'agent can' : s.owner === 'you' ? 'you' : 'wait'}</span>
          </div>
        ))}</div>
      </section>

      {(composio?.category === 'byo' || composio?.category === 'managed') && <section className="g-sec">
        <div className="laststep">
          <span className="label">Last step · connect it in Composio</span>
          <p>{composio.category === 'managed' ? 'Composio already has a managed app for this toolkit. If you register your own (your name on the consent screen, scopes it doesn’t request), connect it like this: ' : ''}{composio.category === 'managed' ? 'create' : 'Create'} an auth config for the <code>{composio.slug}</code> toolkit with your own OAuth app, and paste the client ID and secret from the steps above. In the provider&apos;s portal, set the redirect URI to Composio&apos;s callback, <code>https://backend.composio.dev/api/v3/toolkits/auth/callback</code>, and use the same value as <code>oauth_redirect_uri</code> in the auth config, or users hit <code>redirect_uri_mismatch</code>.</p>
          <p className="muted small">From <a href="https://docs.composio.dev/docs/custom-auth-configs" target="_blank" rel="noreferrer">Composio&apos;s custom auth config docs</a>, read 2026-12-06. Not part of the provider&apos;s evidence above.</p>
        </div>
      </section>}

      <section className="g-sec split">
        <div className="card flat"><h3 className="card-h agent">What an agent can do for you</h3><ul>{g.agent_can.map((x) => <li key={x}>{x}</li>)}</ul></div>
        <div className="card flat"><h3 className="card-h">Where you take over</h3><ul>{g.you_must.map((x) => <li key={x}>{x}</li>)}</ul></div>
      </section>

      <KitView slug={g.slug} appName={g.app_name} />

      <section className="g-sec">
        <h2>Requirements</h2>
        <div className="list">{g.requirements.map((r, i) => <div key={i} className={'li' + (shown(r) ? '' : ' dim')}>{r.text}<Chip it={r} /></div>)}</div>
      </section>

      <section className="g-sec">
        <h2>Nuances and gotchas</h2>
        <div className="list">{g.nuances.map((r, i) => <div key={i} className={'li' + (shown(r) ? '' : ' dim')}>{r.text}<Chip it={r} /></div>)}</div>
      </section>

      {g.blockers.length > 0 && <section className="g-sec">
        <h2>If you get blocked</h2>
        <div className="list">{g.blockers.map((b, i) => (
          <div key={i} className={'blocker' + (shown(b) ? '' : ' dim')}>
            <div><span className="label">Problem</span>{b.text} <Chip it={b} /></div>
            <div><span className="label">What to do</span>{b.fix}</div>
          </div>
        ))}</div>
      </section>}

      {g.open_questions.length > 0 && <section className="g-sec">
        <h2>What we could not verify</h2>
        <div className="note"><ul>{g.open_questions.map((q) => <li key={q}>{q}</li>)}</ul></div>
      </section>}

      <section className="g-sec">
        <h2>Evidence</h2>
        {g.attempts.length > 0 ? <div className="ev-grid">{g.attempts.map((a) => (
          <div key={a.id} id={`ev-${a.id}`} className="shot">
            {a.shot && <img src={`/api/shot/${a.shot}`} alt={`Screenshot of ${a.final_url}`} loading="lazy" />}
            <div><span className="chip tested">{a.id} · tested</span> <span className="muted">{a.via} · {a.at.slice(0, 10)}</span><p style={{ marginTop: 6 }}>{a.observation}</p></div>
          </div>
        ))}</div> : <p className="muted small">No browser attempt ran for this guide, so nothing here is labelled tested.</p>}
        <div style={{ marginTop: 18 }}>{g.sources.map((s) => (
          <div key={s.id} id={`ev-${s.id}`} className="src">
            <code>{s.id}</code>
            <a href={s.url} target="_blank" rel="noreferrer" className={s.ok ? '' : 'bad'}>{decodeEntities(s.title)}</a>
            <span className="muted small">{s.ok && s.official === false && <span className="chip uncertain" style={{ marginRight: 8 }}>3rd-party</span>}{s.ok ? `read ${s.accessed_at.slice(0, 10)}${s.read_via === 'browser' ? ' in a browser' : ''}` : isAppPage(s.url) ? 'sign-in or dashboard page, see the browser attempt' : `${unreadableReason(s.status)}, not used`}</span>
          </div>
        ))}</div>
        {(g.checks.notes.length > 0 || g.human_review) && <div className="note" style={{ marginTop: 18 }}>
          <h3 className="card-h">What the checks changed</h3>
          <ul>{g.checks.notes.map((n) => <li key={n}>{n}</li>)}{g.human_review?.notes.map((n) => <li key={n}><b>Spot-check:</b> {n}</li>)}</ul>
        </div>}
        <div style={{ marginTop: 18 }}><ReportButton slug={g.slug} /></div>
        <p className="muted small" style={{ marginTop: 14 }}>Built with {g.model}. Labels are computed from the evidence each statement cites, never written by the model. <a href="/method" style={{ textDecoration: 'underline' }}>How this works</a></p>
      </section>
    </div>
  )
}
