'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Diff } from './GuideView'
import AppIcon from './AppIcon'

export type Row = { slug: string; name: string; band: string; composio: string; difficulty: number; handsOn: string; wait: string; t: { tested: number; sourced: number; uncertain: number } }

/** The auto-generated part of the library: compact, filterable by name and difficulty. */
export default function LibraryTable({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState('')
  const [d, setD] = useState(0)
  const [own, setOwn] = useState(false)
  const shown = rows.filter((r) => (!d || Math.round(r.difficulty) === d) && (!own || r.composio === 'byo') && r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <div className="libbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${rows.length} apps`} aria-label="Filter apps" />
        <div className="libd"><button className={own ? 'on' : ''} onClick={() => setOwn(!own)} title="Apps where Composio has no managed OAuth app">Needs own app</button><i className="libd-sep" />{[0, 1, 2, 3, 4, 5].map((n) => <button key={n} className={d === n ? 'on' : ''} onClick={() => setD(n)}>{n ? `${n}/5` : 'All'}</button>)}</div>
      </div>
      <table className="libt"><thead><tr><th>App</th><th>Difficulty</th><th>Hands-on</th><th>Wait</th><th>Evidence <span className="muted">tested·sourced·uncertain</span></th></tr></thead><tbody>
        {shown.map((r) => <tr key={r.slug}>
          <td><Link href={`/g/${r.slug}`} className="libname"><AppIcon slug={r.slug} name={r.name} size={32} /><span><b>{r.name}</b><span className="muted small">{r.band}{r.composio === 'byo' && <span className="ctag byo inline">needs own app</span>}</span></span></Link></td>
          <td><Diff n={r.difficulty} /></td><td>{r.handsOn}</td><td>{r.wait}</td>
          <td className="small"><span style={{ color: 'var(--ok)' }}>{r.t.tested}</span> · <span style={{ color: '#a9adff' }}>{r.t.sourced}</span> · <span style={{ color: 'var(--warn)' }}>{r.t.uncertain}</span></td>
        </tr>)}
        {!shown.length && <tr><td colSpan={5} className="muted">No match. Type it in the search box above to generate a guide.</td></tr>}
      </tbody></table>
    </>
  )
}
