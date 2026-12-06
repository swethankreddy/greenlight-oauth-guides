'use client'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import type { Event, StepId } from '@/lib/pipeline'
import type { Source, Attempt } from '@/lib/schema'
import Icon from './Icon'
import AppIcon from './AppIcon'
import { decodeEntities, unreadableReason, isAppPage } from '@/lib/text'

const ORDER: [StepId, string][] = [
  ['resolve', 'Identify the app'],
  ['research', 'Search review rules & timelines'],
  ['docs', 'Read official docs'],
  ['attempt', 'Try the developer portal (real browser)'],
  ['write', 'Write the guide from evidence'],
  ['check', 'Check claims against their sources'],
  ['save', 'Save shareable guide'],
]
type St = { status: 'pending' | 'running' | 'done' | 'skipped' | 'failed'; detail?: string }

/** Plain-language error for people; the raw message stays available on hover. */
function friendly(m: string): string {
  if (/API key not valid|API_KEY_INVALID|GEMINI_API_KEY is not set|PERMISSION_DENIED/i.test(m)) return 'The AI service rejected our request (configuration problem on our side).'
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(m)) return 'The AI service is rate-limiting us right now.'
  if (/Daily generation limit/i.test(m)) return 'Today’s free demo runs are used up.'
  if (/503|UNAVAILABLE|overloaded|500|INTERNAL/i.test(m)) return 'The AI service is temporarily unavailable.'
  if (/fetch failed|network|Failed to fetch|terminated/i.test(m)) return 'The connection dropped during the run.'
  return m.length > 160 ? m.slice(0, 160) + '…' : m
}

/** Same rule as the server's slugify (lib/store.ts), duplicated to keep this client bundle free of fs. */
const slugOf = (s: string) => s.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\.(com|io|ai|dev|app|co|net|org)(\/.*)?$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'app'

export default function LiveRun() {
  const params = useSearchParams()
  const app = params.get('app') || ''
  const fresh = params.get('fresh') === '1'
  const replay = params.get('replay') || '' // slug of a recorded run to play back
  const router = useRouter()
  const [recorded, setRecorded] = useState<{ at: string; input: string; other: boolean } | null>(null)
  const [fallback, setFallback] = useState('') // slug of a recording to offer when a live run fails
  const [steps, setSteps] = useState<Record<string, St>>({})
  const [info, setInfo] = useState<{ name: string; company: string; portal: string } | null>(null)
  const [sources, setSources] = useState<Source[]>([])
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [slug, setSlug] = useState('')
  const [err, setErr] = useState('')
  const [secs, setSecs] = useState(0)
  const started = useRef(false)

  const apply = (e: Event | { type: 'ping' }) => {
    if (e.type === 'step') setSteps((s) => ({ ...s, [e.id]: { status: e.status, detail: e.detail } }))
    else if (e.type === 'app') setInfo(e)
    else if (e.type === 'source') setSources((s) => [...s, e.source])
    else if (e.type === 'attempt') setAttempts((s) => [...s, e.attempt])
    else if (e.type === 'guide') setSlug(e.slug)
    else if (e.type === 'error') {
      setErr(e.message)
      // Nothing is running any more: don't leave a step spinning.
      setSteps((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.status === 'running' ? { ...v, status: 'failed' as const } : v])))
    }
  }

  // Replay: play a recorded run's events back at their original pace. Clearly labelled as a recording.
  useEffect(() => {
    if (!replay || started.current) return
    started.current = true
    const timers: ReturnType<typeof setTimeout>[] = []
    fetch(`/api/runs/${encodeURIComponent(replay)}?fallback=1`).then(async (r) => {
      if (!r.ok) { setErr('No recorded run is available.'); return }
      const run = (await r.json()) as { slug: string; input: string; recorded_at: string; events: { t: number; e: Event }[] }
      setRecorded({ at: run.recorded_at, input: run.input, other: run.slug !== replay })
      for (const { t, e } of run.events) timers.push(setTimeout(() => apply(e), t))
    }).catch(() => setErr('Could not load the recording.'))
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay])

  // When a live run fails, look for a recording to offer: this app's own, else any committed one.
  useEffect(() => {
    if (!err || replay || !app) return
    fetch(`/api/runs/${slugOf(app)}?fallback=1`).then(async (r) => { if (r.ok) setFallback((await r.json()).slug) }).catch(() => {})
  }, [err, replay, app])

  useEffect(() => {
    if (!app || replay || started.current) return
    started.current = true
    ;(async () => {
      try {
        const r = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app, fresh }) })
        if (r.ok && r.headers.get('content-type')?.includes('application/json')) {
          const j = await r.json()
          if (j.cached) { router.replace(`/g/${j.cached}?reused=1`); return }
        }
        if (!r.ok || !r.body) { setErr((await r.json().catch(() => ({}))).error || `Request failed (${r.status})`); return }
        const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1)
            if (!line.trim()) continue
            const e = JSON.parse(line) as Event | { type: 'ping' }
            apply(e)
          }
        }
      } catch (e) { setErr(String((e as Error).message)) }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, fresh, router, replay])

  // Elapsed-time badge: its own effect so dev-mode double effects can't cancel it.
  const finished = !!slug || !!err
  useEffect(() => {
    if ((!app && !replay) || finished) return
    const t0 = Date.now() - secs * 1000
    const timer = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 500)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, replay, finished])

  if (!app && !replay) return <div className="narrow" style={{ padding: '80px 0' }}><h1>No app given</h1><p className="lead" style={{ marginTop: 12 }}><Link href="/" style={{ textDecoration: 'underline' }}>Go back</Link> and type an app name.</p></div>

  return (
    <div className="wrap" style={{ paddingTop: 48 }}>
      <span className={`badge${replay ? ' replay' : ''}`}>{replay && !slug && <Icon name="play" size={11} />}{replay ? (slug ? `Replay finished · ${secs}s` : `Replay of a recorded run · ${secs}s`) : slug ? `Finished in ${secs}s` : err ? 'Stopped' : `Generating live · ${secs}s`}</span>
      <div className="g-title" style={{ marginTop: 14 }}>{(slug || info?.name) && <AppIcon slug={slug || slugOf(info!.name)} name={info?.name || app} size={48} />}<h1 style={{ fontSize: 'clamp(30px,4vw,44px)' }}>{info?.name || app || recorded?.input || '…'}</h1></div>
      {recorded && <div className="card flat replaynote" style={{ marginTop: 16 }}>
        <b>This is a recording, not a live run.</b> It replays the real run of “{recorded.input}” from {recorded.at.slice(0, 10)} at its original pace: the same steps, sources and screenshots. No model is called.
        {recorded.other && <> There is no recording for the app you asked about, so this shows another app.</>}
      </div>}
      <p className="muted" style={{ marginTop: 8 }}>{info ? <>{info.company}{info.portal && <> · portal: <a href={info.portal} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>{info.portal}</a></>}</> : 'An agent is researching this app. This usually takes 1–2 minutes.'}</p>

      {err && <div className="err" style={{ marginTop: 20 }}><span title={err}>Something went wrong: {friendly(err)}</span>
        <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {/* A full page load (plain <a>), not client navigation: this page's run state must start fresh. */}
          {fallback && <a className="btn sm" href={`/generate?replay=${fallback}`}><Icon name="play" size={12} />Watch a recorded run instead{fallback !== slugOf(app) ? ` (${fallback})` : ''}</a>}
          <Link className="btn ghost sm" href="/#library">Browse ready-made guides</Link>
        </div>
      </div>}
      {slug && <div className="card" style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', boxShadow: 'inset 0 0 0 1px var(--glow)' }}>
        <div><h3>Guide ready</h3><p className="small">Shareable at /g/{slug}</p></div>
        <Link className="btn" href={`/g/${slug}`}>Open the guide <Icon name="arrow" /></Link>
      </div>}

      <div className="run" style={{ marginTop: 28 }}>
        <div className="term">
          <div className="term-t"><i /><i /><i /><span>agent</span></div>
          {ORDER.map(([id, label]) => {
            const s = steps[id] ?? { status: 'pending' as const }
            return <div key={id} className={`rs ${s.status}`}><i className="dot" /><div><b>{label}</b>{s.detail && <span>{s.detail}</span>}</div></div>
          })}
        </div>
        <div className="feed">
          <h3 className="card-h">What the agent found</h3>
          {attempts.map((a) => (
            <div key={a.id} className="shot" style={{ animation: 'in .4s ease' }}>
              {a.shot && <img src={`/api/shot/${a.shot}`} alt={`Screenshot of ${a.final_url}`} />}
              <div><span className="chip tested">{a.id} · tested</span> <span className="muted">{a.via}</span><p style={{ marginTop: 6 }}>{a.observation}</p></div>
            </div>
          ))}
          {sources.map((s) => (
            <div key={s.id} className="src"><code>{s.id}</code><a href={s.url} target="_blank" rel="noreferrer" className={s.ok ? '' : 'bad'}>{decodeEntities(s.title)}</a><span className="muted small">{s.ok ? `${Math.round(s.chars / 100) / 10}k chars${s.read_via === 'browser' ? ' · browser' : ''}` : isAppPage(s.url) ? 'sign-in page, see attempt' : `${unreadableReason(s.status)}, not used`}</span></div>
          ))}
          {!sources.length && !attempts.length && <p className="muted small">Sources and screenshots appear here as they arrive.</p>}
        </div>
      </div>
    </div>
  )
}
