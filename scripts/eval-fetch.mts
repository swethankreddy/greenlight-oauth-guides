// Snapshot the official pages behind the spot-checked library guides, so the checker eval
// runs on fixed text (pages change; a snapshot keeps results comparable over time).
import { promises as fs } from 'fs'
import { fetchPage } from '../lib/fetchdocs'
// Docs pages show example tokens in sample responses. Never commit anything token-shaped.
const redact = (t: string) => t.replace(/\b(xox[abposr]-|xapp-|ghp_|gho_|github_pat_|sk-(?:ant-|live_|test_)?|rk_live_|AIza|ya29\.|EAA)[A-Za-z0-9_\-.]{8,}/g, '[example token redacted]')
const apps = ['notion', 'slack', 'gmail', 'linkedin', 'shopify']
const index: Record<string, { url: string; title: string }> = {}
for (const app of apps) {
  const g = JSON.parse(await fs.readFile(`data/library/${app}.json`, 'utf8'))
  for (const s of g.sources.filter((s: { ok: boolean; official?: boolean }) => s.ok && s.official !== false)) {
    const p = await fetchPage(s.url)
    if (!p.ok) { console.log('skip', app, s.id, p.status); continue }
    const key = `${app}-${s.id}`
    await fs.writeFile(`data/evals/pages/${key}.txt`, redact(p.text))
    index[key] = { url: p.url, title: p.title }
    console.log(key, p.text.length, p.url.slice(0, 90))
  }
}
await fs.writeFile('data/evals/pages/index.json', JSON.stringify(index, null, 2))
