import { z } from 'zod'
import { ThinkingLevel } from '@google/genai'
import { grounded, structured, firstJson, FAST, SMART } from './gemini'
import { judge, testedPass } from './checker'
import { resolveRedirect } from './fetchdocs'
import { readSources } from './sources'
import { openBrowser, look } from './browser'
import { saveGuide, saveShot, slugify } from './store'
import { loadWalk } from './walks'
import { sanitize, allItems } from './evidence'
import { Draft, type Guide, type Source, type Attempt } from './schema'

export type StepId = 'resolve' | 'research' | 'docs' | 'attempt' | 'write' | 'check' | 'save'
export type Event =
  | { type: 'step'; id: StepId; status: 'running' | 'done' | 'skipped' | 'failed'; detail?: string }
  | { type: 'app'; name: string; company: string; portal: string }
  | { type: 'source'; source: Source }
  | { type: 'attempt'; attempt: Attempt }
  | { type: 'guide'; slug: string }
  | { type: 'error'; message: string }

/** Tiny async queue so parallel steps can stream events as they finish. */
function channel<T>() {
  const buf: T[] = []
  let wake: (() => void) | null = null
  let closed = false
  return {
    push(v: T) { buf.push(v); wake?.(); wake = null },
    close() { closed = true; wake?.(); wake = null },
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (buf.length) { yield buf.shift()!; continue }
        if (closed) return
        await new Promise<void>((r) => (wake = r))
      }
    },
  }
}

type Resolved = { official_domains: string[]; name: string; company: string; homepage: string; supports_oauth: string; developer_portal_url: string; create_app_url: string; oauth_docs: string[]; review_docs: string[] }

const RESOLVE = (input: string) => `You help developers who need to register an OAuth app with a third-party provider so their AI agent's users can connect accounts.
Identify the app the developer means by: "${input}".
Use Google Search. Prefer the provider's OWN official developer documentation.
Reply with ONLY a JSON object in a \`\`\`json block with keys:
name, company, homepage, supports_oauth ("yes"|"no"|"unclear"),
developer_portal_url (where a developer creates/registers an OAuth app),
create_app_url (direct link to the create-app page if known, else ""),
oauth_docs (array of official URLs about OAuth/authorization/scopes),
review_docs (array of official URLs about app review, verification, marketplace/partner approval, or production access),
official_domains (array of hostnames the provider owns for docs and developer pages, e.g. ["dropbox.com","docs.dropboxapi.com"]).`

const RESEARCH = (r: Resolved) => `Research what it takes for a developer to get an OAuth app for ${r.name} (${r.company}) ready for real external users.
The developer's AI agent will read and act on users' data (not only sign-in). Cover, with specifics: (1) how to create the OAuth app and which fields are required, (2) access tiers: which scopes/API products are self-serve and which need review or a partner program,
(3) whether an app review / verification / security assessment / partner program is required before production or before more than N users,
(4) stated review timelines and real-world reports of how long it takes, (5) common rejection reasons, (6) requirements like privacy policy,
verified domain, business entity, demo video, (7) sandbox/test-user modes that let you build before approval.
Be concrete and say clearly when something is unofficial or unclear. Use Google Search.`

export async function* generate(input: string, opts: { mode?: 'live' | 'library' } = {}): AsyncGenerator<Event> {
  const ch = channel<Event>()
  const run = (async () => {
    const t0 = Date.now()
    const started: Record<string, number> = {}
    const emit = (e: Event) => {
      if (e.type === 'step') {
        if (e.status === 'running' && !started[e.id]) started[e.id] = Date.now()
        else if (e.status !== 'running' && started[e.id]) e = { ...e, detail: `${e.detail ?? ''} · ${((Date.now() - started[e.id]) / 1000).toFixed(1)}s` }
      }
      ch.push(e)
    }
    try {
      // 1. Resolve the app
      emit({ type: 'step', id: 'resolve', status: 'running', detail: `Identifying “${input}”` })
      const res = await grounded(RESOLVE(input))
      const j = (firstJson(res.text) ?? {}) as Partial<Resolved>
      const r: Resolved = {
        name: j.name || input, company: j.company || '', homepage: j.homepage || '', supports_oauth: j.supports_oauth || 'unclear',
        developer_portal_url: j.developer_portal_url || '', create_app_url: j.create_app_url || '',
        oauth_docs: (j.oauth_docs || []).filter(Boolean), review_docs: (j.review_docs || []).filter(Boolean),
        official_domains: (j.official_domains || []).map((d) => String(d).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')).filter((d) => d.includes('.')),
      }
      // Nothing identifiable (no website, domain or portal): stop here instead of writing a guide about a guess.
      if (!r.homepage && !r.official_domains.length && !r.developer_portal_url) {
        emit({ type: 'step', id: 'resolve', status: 'failed', detail: 'No app found' })
        throw new Error(`Couldn’t find an app called “${input}”. Check the spelling, or paste the app’s website.`)
      }
      emit({ type: 'app', name: r.name, company: r.company, portal: r.developer_portal_url })
      emit({ type: 'step', id: 'resolve', status: 'done', detail: `${r.name}${r.company ? ' · ' + r.company : ''} · OAuth: ${r.supports_oauth}` })

      // One browser for the whole run, opened only when something needs it (portal attempt or a JavaScript page).
      let browserP: ReturnType<typeof openBrowser> | null = null
      const getBrowser = () => (browserP ??= openBrowser())

      // 2–4 in parallel: grounded research, read docs, real browser attempt
      const research = (async () => {
        emit({ type: 'step', id: 'research', status: 'running', detail: 'Searching review rules, timelines, rejection reasons' })
        const out = await grounded(RESEARCH(r))
        emit({ type: 'step', id: 'research', status: 'done', detail: `${out.urls.length} search results used` })
        return out
      })()

      const docs = (async () => {
        // Wait for the research search so we can also read the real pages Google returned
        // (the first model step sometimes invents plausible-looking doc URLs that 404).
        const notes = await research
        emit({ type: 'step', id: 'docs', status: 'running', detail: 'Reading official documentation' })
        const grounding = await Promise.all([...res.urls, ...notes.urls].slice(0, 12).map((u) => resolveRedirect(u.uri)))
        // Fetch more candidates than we keep: the model's suggested URLs are sometimes invented (404).
        // Keep the first 10 readable pages in priority order, and show up to 3 dead links as "ignored".
        // readSources adds real pages from the provider's llms.txt, repairs dead links from it, renders
        // JavaScript-only pages in the browser, respects blocks, and leaves sign-in pages to the attempt.
        const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }
        const hosts = [...new Set([...r.oauth_docs, ...r.review_docs, r.developer_portal_url].map(hostOf).filter(Boolean))]
        const read = await readSources([...r.oauth_docs, ...r.review_docs, r.developer_portal_url, ...grounding], {
          hosts, getBrowser: async () => (await getBrowser().catch(() => null))?.browser ?? null,
        })
        const fetched = read.pages
        // Redirects can land two URLs on the same page; keep the first copy.
        const finals = new Set<string>()
        const unique = fetched.filter((p) => { const k = p.url.replace(/#.*$/, '').replace(/\/$/, ''); if (finals.has(k)) return false; finals.add(k); return true })
        const pages = [...unique.filter((p) => p.ok).slice(0, 10), ...unique.filter((p) => !p.ok).slice(0, 3)]
        const own = new Set([r.homepage, r.developer_portal_url, ...r.oauth_docs, ...r.review_docs].map(baseDomain).filter(Boolean))
        // Exact hosts the provider owns (docs.dropboxapi.com), without trusting a whole shared domain.
        const ownHost = (u: string) => { try { const h = new URL(u).hostname.replace(/^www\./, ''); return r.official_domains.some((d) => h === d || h.endsWith('.' + d)) } catch { return false } }
        const sources: (Source & { text: string })[] = pages.map((p, i) => ({
          id: `S${i + 1}`, url: p.url, title: p.title || p.url, ok: p.ok, status: p.status, read_via: p.read_via, official: (own.has(baseDomain(p.url)) || ownHost(p.url)) && !isForum(p.url), chars: p.text.length, accessed_at: new Date().toISOString(), text: p.text,
        }))
        for (const s of sources) { const { text: _t, ...pub } = s; emit({ type: 'source', source: pub }) }
        const ok = sources.filter((s) => s.ok).length
        const dead = sources.filter((s) => s.status === 404).length
        emit({ type: 'step', id: 'docs', status: ok ? 'done' : 'failed', detail: [`${ok} readable pages kept from ${read.candidates} candidates`, read.llmsListed && `${read.llmsUsed} from the provider's llms.txt`, read.repaired && `${read.repaired} dead link(s) replaced`, read.rendered && `${read.rendered} read in the browser`, read.skipped.length && `${read.skipped.length} sign-in/dashboard page(s) left to the browser attempt`, dead && `${dead} suggested URL(s) were 404 and ignored`].filter(Boolean).join(' · ') })
        return sources
      })()

      const attempt = (async () => {
        const targets = [...new Set([r.developer_portal_url, r.create_app_url].filter((u) => /^https?:\/\//.test(u)))].slice(0, 2)
        if (!targets.length) { emit({ type: 'step', id: 'attempt', status: 'skipped', detail: 'No developer portal URL found to open' }); return [] as (Attempt & { text: string })[] }
        emit({ type: 'step', id: 'attempt', status: 'running', detail: 'Opening the developer portal in a real browser' })
        let b: Awaited<ReturnType<typeof openBrowser>> = null
        try { b = await getBrowser() } catch (e) { emit({ type: 'step', id: 'attempt', status: 'failed', detail: String((e as Error).message) }); return [] }
        if (!b) { emit({ type: 'step', id: 'attempt', status: 'skipped', detail: 'No browser available in this environment' }); return [] }
        const out: (Attempt & { text: string })[] = []
        try {
          for (const [i, url] of targets.entries()) {
            try {
              const seen = await look(b.browser, url)
              const shotId = `${slugify(r.name)}-${Date.now().toString(36)}-${i + 1}`
              await saveShot(shotId, seen.shot)
              const a: Attempt & { text: string } = {
                id: `A${i + 1}`, url, final_url: seen.final_url, title: seen.title, login_wall: seen.login_wall,
                observation: `Opened ${short(url)} → landed on ${short(seen.final_url)} (“${seen.title}”). ${seen.login_wall ? 'A sign-in wall appeared; the agent stopped here (it never enters credentials).' : 'No sign-in wall; page content was readable.'}${seen.headings.length ? ' Headings: ' + seen.headings.slice(0, 6).join(' | ') + '.' : ''}${seen.buttons.length ? ' Buttons/links: ' + seen.buttons.slice(0, 8).join(' | ') + '.' : ''}`,
                shot: shotId, via: b.via, at: new Date().toISOString(), text: seen.text,
              }
              out.push(a)
              const { text: _t, ...pub } = a
              emit({ type: 'attempt', attempt: pub })
            } catch (e) {
              emit({ type: 'step', id: 'attempt', status: 'running', detail: `Could not open ${url}: ${String((e as Error).message).slice(0, 80)}` })
            }
          }
        } catch { /* per-URL errors are reported above */ }
        // Recorded signed-in walk for this app, if a maintainer has done one (see lib/walks.ts).
        const walk = await loadWalk(slugify(r.name || input))
        for (const w of walk) {
          const a = { ...w, id: `A${out.length + 1}` }
          out.push(a)
          const { text: _t, ...pub } = a
          emit({ type: 'attempt', attempt: pub })
        }
        emit({ type: 'step', id: 'attempt', status: out.length ? 'done' : 'failed', detail: out.length ? `${out.length - walk.length} page(s) observed via ${b.via}${out.some((a) => a.login_wall) ? ' · stopped at sign-in' : ''}${walk.length ? ` · ${walk.length} signed-in walk step(s) recorded with a test account` : ''}` : 'Could not open the portal' })
        return out
      })()

      const [notes, sources, attempts] = await Promise.all([research, docs, attempt]).finally(async () => {
        const b = await browserP?.catch(() => null); await b?.close().catch(() => {})
      })

      // 5. Write the guide (structured output; every statement must cite S#/A# IDs)
      emit({ type: 'step', id: 'write', status: 'running', detail: 'Writing the guide from evidence' })
      const evidenceBlock = [
        ...sources.filter((s) => s.ok).map((s) => `### ${s.id} — ${s.official ? 'OFFICIAL' : 'THIRD-PARTY (not the provider)'} — ${s.title}\nURL: ${s.url}\n${s.text.slice(0, s.official ? 12000 : 4000)}`),
        ...attempts.map((a) => `### ${a.id} — REAL BROWSER ATTEMPT (${a.via})\n${a.observation}\nVisible text excerpt:\n${a.text.slice(0, 1500)}`),
      ].join('\n\n')
      const draft = await structured(Draft, `You write OAuth-app setup guides for developers building AI agents. Their users will connect ${r.name} accounts, so the developer must register their own OAuth app with ${r.company || r.name} and get it ready (and approved, if required) for real users.

App: ${r.name} (${r.company}). Developer portal: ${r.developer_portal_url || 'unknown'}. OAuth support per research: ${r.supports_oauth}.

EVIDENCE (the ONLY things you may cite, by ID):
${evidenceBlock || '(no readable sources)'}

RESEARCH NOTES (from web search; use them to know what to look for, but you may NOT cite them. If a fact appears only here, put it in a statement with ev: [] and unsure: true):
${notes.text.slice(0, 7000)}

Rules:
- Every statement's "ev" must list the S#/A# IDs that directly support it. Cite A# only for things the browser attempt actually saw.
- A# entries marked "signed-in walk" are a real run through the signed-in portal with a test account. They show the portal as it is today: where they disagree with docs about screen names, menus, order of steps or form validation, follow the walk and mention the old name. Turn what they observed (validation errors, caps, locked steps, required fields) into concrete steps, nuances and blockers.
- Prefer OFFICIAL sources. If only THIRD-PARTY sources support a statement, still cite them but set unsure: true when it concerns provider policy, review, or timelines.
- Set unsure: true when evidence is indirect, conflicting, old, or missing. Do not guess silently.
- The developer is building an AI AGENT that reads and acts on its users' ${r.name} data on their behalf (not just "sign in with"). Access often depends on scopes/products: list them in "tiers" from easiest to hardest (self-serve / review required / partner-gated), each citing evidence.
- The headline difficulty, band, times and steps must describe the tier such an agent most likely needs (set headline_tier to that tier's use_case). If that tier is partner-gated or approval is discretionary, difficulty is 5.
- If a tier only works up to a cap (e.g. "up to 10 installs", "25 connections", "100 servers", "5 test users"), it is NOT the headline tier for a product with real external users: the headline must describe what it takes to go beyond the cap (certification, verification, review), and the difficulty must reflect that. Mention the capped tier as the way to start building.
- Write for a busy developer: short, concrete, imperative. No marketing language.
- steps: the path from zero to "real users can connect", in order, each with an owner: agent (research, pre-filling, drafting text, checking status), you (sign in, accept terms, publish policy pages, record demo, submit), or wait (provider review).
- Time: hands_on = the developer's own work in minutes; wait = days waiting on the provider before real users can connect (0 if none). Give honest ranges.
- difficulty: 1 self-serve in an hour, 2 easy with minor config, 3 needs some review or policy work, 4 formal verification/security review likely, 5 partner-gated or approval at the provider's discretion.
- open_questions: what you could not verify and exactly how the developer could find out.`, SMART(), ThinkingLevel.LOW)
      const g0: Guide = sanitize({
        ...draft,
        slug: slugify(r.name || input), input, generated_at: new Date().toISOString(), mode: opts.mode ?? 'live',
        model: `${FAST()} (search) + ${SMART()} (writing)`, developer_portal_url: r.developer_portal_url,
        sources: sources.map(({ text: _t, ...s }) => s), attempts: attempts.map(({ text: _t, ...a }) => a),
        checks: { downgraded: 0, notes: [] },
      })
      emit({ type: 'step', id: 'write', status: 'done', detail: `${allItems(g0).length} statements, each citing its evidence` })

      // 6. Check: a second model pass tests each cited statement against its cited text
      emit({ type: 'step', id: 'check', status: 'running', detail: 'Checking each claim against the text it cites' })
      const g = await check(g0, sources, attempts)
      emit({ type: 'step', id: 'check', status: 'done', detail: g.checks.downgraded ? `${g.checks.downgraded} claim(s) downgraded to uncertain` : 'All cited claims supported' })

      // 7. Save
      emit({ type: 'step', id: 'save', status: 'running' })
      await saveGuide(g)
      emit({ type: 'step', id: 'save', status: 'done', detail: `Done in ${Math.round((Date.now() - t0) / 1000)}s` })
      emit({ type: 'guide', slug: g.slug })
    } catch (e) {
      emit({ type: 'error', message: String((e as Error)?.message || e).slice(0, 300) })
    } finally {
      ch.close()
    }
  })()
  for await (const e of ch) yield e
  await run
}

async function check(g: Guide, sources: { id: string; text: string; ok: boolean }[], attempts: { id: string; observation: string; text: string }[]): Promise<Guide> {
  const items = allItems(g).filter(({ item }) => item.ev.length && !item.unsure)
  if (!items.length) return g
  const text = new Map<string, string>([...sources.filter((s) => s.ok).map((s) => [s.id, s.text] as const), ...attempts.map((a) => [a.id, a.observation + '\n' + a.text.slice(0, 1500)] as const)])
  const statements = items.map(({ item }) => ({ ev: item.ev, text: `${'title' in item ? (item as { title: string }).title + ': ' : ''}${item.text}` }))
  try {
    const results = await judge(statements, text)
    let down = 0
    const notes: string[] = []
    for (const res of results) {
      const hit = items[res.n]
      if (hit && res.supported === 'no') { hit.item.unsure = true; down++; notes.push(`Downgraded: “${hit.item.text.slice(0, 90)}…”: ${res.why}`) }
    }
    // Second pass: keep "tested" only where the browser evidence alone supports the claim.
    const attemptText = new Map([...text].filter(([id]) => id.startsWith('A')))
    const narrowed = await testedPass(statements, attemptText)
    for (const r of narrowed) {
      const hit = items[r.n]
      if (!hit || hit.item.unsure) continue
      hit.item.ev = r.ev
      if (!r.ev.length) hit.item.unsure = true
    }
    if (narrowed.length) notes.push(`${narrowed.length} claim(s) cite the browser but were only partly seen there, so they are labelled by their docs instead of “tested”.`)
    return { ...g, checks: { downgraded: down, notes: [...g.checks.notes, ...notes] } }
  } catch (e) {
    return { ...g, checks: { ...g.checks, notes: [...g.checks.notes, `Claim check could not run: ${String((e as Error).message).slice(0, 120)}`] } }
  }
}

/** example.co.uk-safe-ish registrable domain: last two labels (three for common 2nd-level ccTLDs). */
function baseDomain(u: string): string {
  try {
    const h = new URL(u).hostname.replace(/^www\./, '').split('.')
    const n = /^(co|com|org|net|gov|ac)$/.test(h[h.length - 2] ?? '') && h.length > 2 ? 3 : 2
    return h.slice(-n).join('.')
  } catch { return '' }
}

/** User posts on the provider's own domain (community.x.com) are not provider policy. */
function isForum(u: string): boolean {
  try { return /^(community|forums?|discuss|support-community|answers)\./.test(new URL(u).hostname.replace(/^www\./, '')) } catch { return false }
}

/** URLs for humans: drop long query strings (sign-in redirects carry kilobytes of state). */
function short(u: string): string {
  try { const x = new URL(u); return x.origin + x.pathname + (x.search && x.search.length < 40 ? x.search : x.search ? '?…' : '') } catch { return u.slice(0, 120) }
}
