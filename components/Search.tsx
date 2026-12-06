'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function Search({ tries = [] as string[] }) {
  const [v, setV] = useState('')
  const router = useRouter()
  const go = (app: string) => { const a = app.trim(); if (a.length > 1) router.push(`/generate?app=${encodeURIComponent(a)}`) }
  return (
    <>
      <form className="search" onSubmit={(e) => { e.preventDefault(); go(v) }}>
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="App name or website, e.g. Pipedrive or docusign.com" aria-label="App name or website" autoFocus />
        <button className="btn" type="submit" disabled={v.trim().length < 2}>Generate guide</button>
      </form>
      {tries.length > 0 && <div className="tries"><span className="muted">Try one we haven’t prepared:</span>{tries.map((t) => <button key={t} onClick={() => go(t)}>{t}</button>)}</div>}
    </>
  )
}
