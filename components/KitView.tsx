'use client'
import { useEffect, useState } from 'react'
import type { Kit } from '@/lib/kit'
import Icon from './Icon'

/** "Setup kit" section on a guide: values to paste into the developer portal, drafted from the guide. */
export default function KitView({ slug, appName }: { slug: string; appName: string }) {
  const [kit, setKit] = useState<Kit | null>(null)
  const [state, setState] = useState<'loading' | 'none' | 'drafting' | 'ready' | 'error'>('loading')
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')

  useEffect(() => {
    fetch(`/api/guides/${slug}/kit`).then(async (r) => {
      if (r.ok) { setKit(await r.json()); setState('ready') } else setState('none')
    }).catch(() => setState('none'))
  }, [slug])

  const draft = async () => {
    setState('drafting'); setErr('')
    const r = await fetch(`/api/guides/${slug}/kit`, { method: 'POST' })
    const j = await r.json().catch(() => ({}))
    if (r.ok) { setKit(j); setState('ready') } else { setErr(j.error || `Error ${r.status}`); setState('error') }
  }
  const copy = async (key: string, text: string) => { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(''), 1400) }
  const copyMd = async () => copy('md', await (await fetch(`/api/guides/${slug}/kit?format=md`)).text())
  const C = ({ k, text }: { k: string; text: string }) => <button className="kcopy" onClick={() => copy(k, text)}>{copied === k ? 'copied' : 'copy'}</button>

  return (
    <section className="g-sec" id="kit">
      <h2>Setup kit <span className="muted small" style={{ fontWeight: 400, marginLeft: 10 }}>what to paste into the {appName} developer portal</span></h2>
      {state === 'loading' && <p className="muted small">Loading…</p>}
      {(state === 'none' || state === 'drafting' || state === 'error') && <div className="card flat kitcta">
        <div><b>Draft the values for you</b><p className="small" style={{ marginTop: 4 }}>Portal fields, the minimum scopes with review justifications, review-form answers, a privacy-policy checklist and an .env template. Drafted only from this guide: no new facts.</p>{err && <p className="err" style={{ marginTop: 8 }}>{err}</p>}</div>
        <button className="btn sm" onClick={draft} disabled={state === 'drafting'}>{state === 'drafting' ? 'Drafting… (~15 s)' : 'Draft setup kit'}</button>
      </div>}
      {state === 'ready' && kit && <div className="kit">
        <div className="kit-bar">
          <span className="muted small">Draft from this guide · {kit.generated_at.slice(0, 10)} · replace every {'{{PLACEHOLDER}}'}</span>
          <button className="btn ghost sm" onClick={copyMd}>{copied === 'md' ? 'Copied' : 'Copy kit as Markdown'}</button>
        </div>

        {kit.scopes.length > 0 && <div className="kblock"><h3>Scopes <span className="muted small">minimum for the headline tier</span></h3>
          {kit.scopes.map((s, i) => <div key={s.scope} className="kscope">
            <div className="kscope-h"><code>{s.scope}</code><C k={`s${i}`} text={s.scope} />
              {s.in_guide ? <span className="chip sourced" title="This exact scope appears in the guide">in guide</span> : <span className="chip uncertain" title="The guide never names this scope. Verify it in the provider's docs"><Icon name="alert" size={12} />not in guide</span>}
              {s.warning && <span className="chip uncertain" title={s.warning}><Icon name="alert" size={12} />guide warns</span>}
            </div>
            <p className="small">{s.purpose}</p>
            {s.warning && <p className="small kwarn">Guide says: {s.warning}</p>}
            <details><summary className="small">Justification for the review form</summary><p className="small">{s.justification} <C k={`j${i}`} text={s.justification} /></p></details>
          </div>)}
        </div>}

        {kit.portal_fields.length > 0 && <div className="kblock"><h3>Developer portal fields</h3>
          <table className="ktable"><tbody>{kit.portal_fields.map((f, i) => <tr key={f.field + i}><th>{f.field}</th><td><code>{f.value}</code> <C k={`f${i}`} text={f.value} />{f.note && <div className="muted small">{f.note}</div>}</td></tr>)}</tbody></table>
        </div>}

        {kit.redirect_uris.length > 0 && <div className="kblock"><h3>Redirect URIs</h3>{kit.redirect_uris.map((u, i) => <div key={u}><code>{u}</code> <C k={`r${i}`} text={u} /></div>)}</div>}

        {kit.review_answers.length > 0 && <div className="kblock"><h3>Review form drafts</h3>{kit.review_answers.map((r, i) => <details key={i}><summary><b className="small">{r.question}</b></summary><p className="small">{r.draft} <C k={`a${i}`} text={r.draft} /></p></details>)}</div>}

        {kit.demo_video_script.length > 0 && <div className="kblock"><h3>Demo video shot list</h3><ol className="small">{kit.demo_video_script.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}

        {kit.privacy_checklist.length > 0 && <div className="kblock"><h3>Privacy policy must cover</h3><ul className="small kcheck">{kit.privacy_checklist.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}

        {kit.env.length > 0 && <div className="kblock"><h3>.env <C k="env" text={kit.env.map((e) => `${e.name}=`).join('\n')} /></h3><pre className="kenv">{kit.env.map((e) => `${e.name}=   # ${e.note}`).join('\n')}</pre></div>}

        {kit.caveats.length > 0 && <div className="kblock"><h3>Double-check before you submit</h3><ul className="small">{kit.caveats.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      </div>}
    </section>
  )
}
