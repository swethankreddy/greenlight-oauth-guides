import type { Browser } from 'playwright-core'

/**
 * Where the real browser runs:
 *  - Browserbase (hosted Chrome) when BROWSERBASE_API_KEY is set: used on Vercel.
 *  - Local Google Chrome otherwise (development on a Mac).
 * Returns null when neither is available, and the pipeline marks the attempt as skipped.
 */
export async function openBrowser(): Promise<{ browser: Browser; via: string; close: () => Promise<void> } | null> {
  const key = process.env.BROWSERBASE_API_KEY
  if (!key && process.env.VERCEL) return null
  const { chromium } = await import('playwright-core')
  if (key) {
    const r = await fetch('https://api.browserbase.com/v1/sessions', {
      method: 'POST',
      headers: { 'X-BB-API-Key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: process.env.BROWSERBASE_PROJECT_ID }),
    })
    if (!r.ok) throw new Error(`Browserbase session failed (${r.status})`)
    const s = (await r.json()) as { connectUrl: string }
    const browser = await chromium.connectOverCDP(s.connectUrl)
    return { browser, via: 'Browserbase (hosted Chrome)', close: () => browser.close() }
  }
  const exe = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  try {
    const browser = await chromium.launch({ executablePath: exe, headless: true })
    return { browser, via: 'local Chrome (headless)', close: () => browser.close() }
  } catch {
    return null
  }
}

const LOGIN_HINTS = /(sign[\s-]?in|log[\s-]?in|accounts\.google\.com|login\.|\/login|\/signin|auth0|okta|sso)/i

export type Seen = { final_url: string; title: string; login_wall: boolean; headings: string[]; buttons: string[]; text: string; shot: Buffer }

/** Open one URL and record what a human would see. Never types credentials. */
export async function look(browser: Browser, url: string): Promise<Seen> {
  const ctx = browser.contexts()[0] ?? (await browser.newContext({ viewport: { width: 1280, height: 860 } }))
  const page = await ctx.newPage()
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
    await page.waitForTimeout(2500)
    const final_url = page.url()
    const title = await page.title()
    const info = await page.evaluate(() => {
      const pick = (sel: string, n: number) => Array.from(document.querySelectorAll(sel)).map((e) => (e as HTMLElement).innerText?.trim()).filter((t) => t && t.length < 120).slice(0, n)
      return {
        headings: pick('h1,h2,h3', 12),
        buttons: pick('button,a[role=button],input[type=submit]', 15),
        pw: !!document.querySelector('input[type=password]'),
        email: !!document.querySelector('input[type=email],input[name*=email i],input[name=identifier]'),
        text: (document.body?.innerText || '').slice(0, 2500),
      }
    })
    const login_wall = info.pw || info.email || LOGIN_HINTS.test(final_url) || /sign in|log in/i.test(title)
    const shot = await page.screenshot({ type: 'jpeg', quality: 55 })
    return { final_url, title, login_wall, headings: info.headings, buttons: info.buttons, text: info.text, shot }
  } finally {
    await page.close().catch(() => {})
  }
}

/** Read a documentation page whose text is drawn by JavaScript. Returns the HTTP status so blocks are respected. */
export async function readRendered(browser: Browser, url: string): Promise<{ status: number; title: string; text: string }> {
  const ctx = browser.contexts()[0] ?? (await browser.newContext({ viewport: { width: 1280, height: 860 } }))
  const page = await ctx.newPage()
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 })
    const status = resp?.status() ?? 0
    if (status >= 400) return { status, title: '', text: '' }
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    const title = await page.title()
    const text = await page.evaluate(() => {
      const main = document.querySelector('main, article, [role=main]') as HTMLElement | null
      const t = (main?.innerText || '').trim()
      return t.length > 400 ? t : (document.body?.innerText || '').trim()
    })
    return { status, title, text }
  } finally {
    await page.close().catch(() => {})
  }
}
