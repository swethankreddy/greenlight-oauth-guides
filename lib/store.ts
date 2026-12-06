import { promises as fs } from 'fs'
import path from 'path'
import type { Guide } from './schema'

/** Guides and screenshots. Upstash Redis in production, ./.data on a laptop. Library guides ship in ./data/library. */
const redis = async () => {
  if (!process.env.UPSTASH_REDIS_REST_URL) return null
  const { Redis } = await import('@upstash/redis')
  return new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
}
// On Vercel the app folder is read-only; without Redis, fall back to /tmp (temporary, per instance).
const DATA = process.env.VERCEL ? '/tmp/greenlight-data' : path.join(process.cwd(), '.data')
const LIB = path.join(process.cwd(), 'data', 'library')

export function slugify(s: string) {
  return s.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\.(com|io|ai|dev|app|co|net|org)(\/.*)?$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'app'
}

export async function libraryGuides(): Promise<Guide[]> {
  try {
    const files = (await fs.readdir(LIB)).filter((f) => f.endsWith('.json'))
    const gs = await Promise.all(files.map(async (f) => JSON.parse(await fs.readFile(path.join(LIB, f), 'utf8')) as Guide))
    return gs.sort((a, b) => a.difficulty - b.difficulty)
  } catch { return [] }
}

export async function getGuide(slug: string): Promise<Guide | null> {
  // Library guides (spot-checked, committed) win over any later live run of the same app.
  const lib = (await libraryGuides()).find((g) => g.slug === slug)
  if (lib) return lib
  const r = await redis()
  if (r) { const g = await r.get<Guide>(`guide:${slug}`); if (g) return g }
  else { try { return JSON.parse(await fs.readFile(path.join(DATA, 'guides', `${slug}.json`), 'utf8')) } catch {} }
  return null
}

export async function saveGuide(g: Guide) {
  const r = await redis()
  if (r) { await r.set(`guide:${g.slug}`, g); await r.zadd('guides:recent', { score: Date.now(), member: g.slug }); return }
  await fs.mkdir(path.join(DATA, 'guides'), { recursive: true })
  await fs.writeFile(path.join(DATA, 'guides', `${g.slug}.json`), JSON.stringify(g, null, 2))
}

export async function recentGuides(n = 12): Promise<Guide[]> {
  const r = await redis()
  if (r) {
    const slugs = await r.zrange<string[]>('guides:recent', 0, n - 1, { rev: true })
    return (await Promise.all(slugs.map((s) => r.get<Guide>(`guide:${s}`)))).filter(Boolean) as Guide[]
  }
  try {
    const dir = path.join(DATA, 'guides')
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json'))
    const gs = await Promise.all(files.map(async (f) => JSON.parse(await fs.readFile(path.join(dir, f), 'utf8')) as Guide))
    return gs.sort((a, b) => b.generated_at.localeCompare(a.generated_at)).slice(0, n)
  } catch { return [] }
}

export async function saveShot(id: string, jpeg: Buffer) {
  const r = await redis()
  if (r) { await r.set(`shot:${id}`, jpeg.toString('base64')); return }
  await fs.mkdir(path.join(DATA, 'shots'), { recursive: true })
  await fs.writeFile(path.join(DATA, 'shots', `${id}.jpg`), jpeg)
}

export async function getShot(id: string): Promise<Buffer | null> {
  if (!/^[a-z0-9-]+$/i.test(id)) return null
  try { return await fs.readFile(path.join(process.cwd(), 'data', 'shots', `${id}.jpg`)) } catch {}
  const r = await redis()
  if (r) { const b = await r.get<string>(`shot:${id}`); return b ? Buffer.from(b, 'base64') : null }
  try { return await fs.readFile(path.join(DATA, 'shots', `${id}.jpg`)) } catch { return null }
}

/** Simple daily cost guard for the public deployment. */
export async function takeBudget(kind: 'budget' | 'kitbudget' = 'budget'): Promise<boolean> {
  // Kits are one small model call (~$0.01), so they get their own, larger daily allowance.
  const max = kind === 'kitbudget' ? Number(process.env.MAX_KITS_PER_DAY || 30) : Number(process.env.MAX_GENERATIONS_PER_DAY || 15)
  const r = await redis()
  if (!r) return true
  const key = `${kind}:${new Date().toISOString().slice(0, 10)}`
  const n = await r.incr(key)
  if (n === 1) await r.expire(key, 60 * 60 * 26)
  return n <= max
}

/**
 * Run recordings: every live run's event timeline, so it can be replayed later (demo safety net,
 * and "watch how this guide was made"). Committed recordings live in ./data/runs.
 */
export type RunLog = { slug: string; input: string; recorded_at: string; events: { t: number; e: unknown }[] }
const RUNS = path.join(process.cwd(), 'data', 'runs')

export async function saveRun(log: RunLog) {
  const r = await redis()
  if (r) { await r.set(`run:${log.slug}`, log); return } // kept as long as its guide
  await fs.mkdir(path.join(DATA, 'runs'), { recursive: true })
  await fs.writeFile(path.join(DATA, 'runs', `${log.slug}.json`), JSON.stringify(log))
}

export async function getRun(slug: string): Promise<RunLog | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null
  try { return JSON.parse(await fs.readFile(path.join(RUNS, `${slug}.json`), 'utf8')) } catch {}
  const r = await redis()
  if (r) return (await r.get<RunLog>(`run:${slug}`)) ?? null
  try { return JSON.parse(await fs.readFile(path.join(DATA, 'runs', `${slug}.json`), 'utf8')) } catch { return null }
}

/** Slugs of committed recordings: always available, even if Redis or Gemini is down. */
export async function committedRuns(): Promise<string[]> {
  try { return (await fs.readdir(RUNS)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() } catch { return [] }
}
