import Link from 'next/link'

export const metadata = { title: 'Not found · Greenlight' }

export default function NotFound() {
  return (
    <main className="narrow notfound">
      <h1>No guide here yet</h1>
      <p className="lead">This link doesn’t match a guide. It may have been mistyped, or nobody has generated a guide for this app yet.</p>
      <div className="nf-actions">
        <Link className="btn" href="/">Generate a guide</Link>
        <Link className="btn ghost" href="/#library">Browse the library</Link>
      </div>
    </main>
  )
}
