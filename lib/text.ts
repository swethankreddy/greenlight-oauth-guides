const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', trade: '™', reg: '®', copy: '©', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·' }

/** Decode HTML entities in page titles (&nbsp;, &#39;, &#x27;, …). Safe for client and server. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : m }
    return NAMED[e.toLowerCase()] ?? m
  }).replace(/\s+/g, ' ').trim()
}

/** Why a source could not be used, in words a reader understands (status is the HTTP code, 0 = no response). */
export function unreadableReason(status?: number): string {
  if (status === undefined) return 'could not be read'
  if (status === 404 || status === 410) return 'page does not exist (404)'
  if (status === 401 || status === 403 || status === 429) return `site blocked automated reading (${status})`
  if (status === 0) return 'no response (timed out)'
  if (status >= 500) return `site error (${status})`
  if (status >= 200 && status < 300) return 'too little text (needs JavaScript or is not a doc page)'
  return `could not read (${status})`
}

/** Sign-in pages, consoles and dashboards: not documentation. The browser attempt covers them. */
export function isAppPage(url: string): boolean {
  try {
    const u = new URL(url)
    const h = u.hostname.replace(/^www\./, '')
    if (/^(accounts|login|signin|auth|sso|id|app|apps|dashboard|console|portal|entra|admin)\./.test(h)) return true
    // In-app settings (linear.app/settings/api), but not docs pages about settings.
    const docsSite = /^(docs|developers?|dev|help|support|learn)\./.test(h) || /\/(docs|documentation|guides|reference|help)\//i.test(u.pathname)
    if (!docsSite && /^\/settings(\/|$)/i.test(u.pathname)) return true
    return /\/(login|log-in|signin|sign-in|signup|sign-up|dashboard|my-apps|myapps)(\/|$)|\/developers\/applications\/?$|\/en\/portal\/dashboard/i.test(u.pathname)
  } catch { return false }
}
