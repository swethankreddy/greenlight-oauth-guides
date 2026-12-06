import type { Metadata } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'
import Link from 'next/link'
import './globals.css'
import VisitingCard from '@/components/VisitingCard'

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', weight: ['400', '500', '600'] })
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', weight: ['400', '500'] })

export const metadata: Metadata = {
  title: 'Greenlight: OAuth app setup & approval guides',
  description: 'Look up any app and get a shareable guide to registering its OAuth app and getting it approved: effort, wait, requirements, and what an agent can do for you.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <nav className="nav"><div className="wrap">
          <Link href="/" className="brand"><i />Greenlight</Link>
          <div className="nav-links">
            <Link href="/#library">Library</Link>
            <Link href="/method">How it works</Link>
            <Link href="/ops">Ops</Link>
            <a href="https://github.com/swethankreddy/greenlight-oauth-guides" target="_blank" rel="noreferrer">GitHub</a>
          </div>
        </div></nav>
        {children}
        <footer className="footer"><div className="wrap">
          <VisitingCard />
          <span>Greenlight: a take-home prototype by Swethank Reddy for the Composio APM Integrations assignment. Not an official Composio product. App names and icons belong to their owners.</span>
          <span>Every claim is labelled <b>tested</b>, <b>sourced</b> or <b>uncertain</b>. <Link href="/method" style={{ textDecoration: 'underline' }}>How labels work</Link></span>
        </div></footer>
      </body>
    </html>
  )
}
