'use client'
import { useState } from 'react'
import { REPORT_KINDS } from '@/lib/reports-kinds'

/** "This is wrong": the cheapest health signal there is, from the people following the guide. */
export default function ReportButton({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('')
  const [detail, setDetail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle')
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setState('sending')
    const r = await fetch('/api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug, kind, detail }) }).catch(() => null)
    const j = await r?.json().catch(() => null)
    setState(r?.ok ? 'sent' : j?.error || 'Could not send. Try again.')
  }
  if (state === 'sent') return <p className="report-done" role="status">Thanks. Reports show up on the <a href="/ops#reports">ops view</a>, and a guide with reports gets re-checked first.</p>
  if (!open) return <button className="btn ghost sm" onClick={() => setOpen(true)}>Report a problem with this guide</button>
  return (
    <form className="report" onSubmit={send}>
      <fieldset>
        <legend>What&apos;s wrong?</legend>
        {REPORT_KINDS.map((k) => <label key={k}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} required /> {k}</label>)}
      </fieldset>
      <label className="report-detail">Details (optional, not shown publicly)
        <textarea value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={1000} rows={3} placeholder="What did you see instead? A link helps." />
      </label>
      <div className="report-actions">
        <button className="btn sm" type="submit" disabled={!kind || state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send report'}</button>
        <button className="btn ghost sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
        {!['idle', 'sending'].includes(state) && <span className="report-err" role="alert">{state}</span>}
      </div>
    </form>
  )
}
