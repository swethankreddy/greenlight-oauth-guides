import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'

/**
 * Reader reports ("this is wrong"). The kind is a fixed list, so it is safe to show publicly on /ops; the free-text
 * detail is stored but never rendered on a page (anonymous input), only read by the maintainer (npm run reports).
 */
import { REPORT_KINDS, type ReportKind } from './reports-kinds'
export { REPORT_KINDS, type ReportKind }
export type Report = { slug: string; kind: ReportKind; detail: string; at: string }

const FILE = path.join(process.env.VERCEL ? '/tmp/greenlight-data' : path.join(process.cwd(), '.data'), 'reports.json')
const redis = async () => {
  if (!process.env.UPSTASH_REDIS_REST_URL) return null
  const { Redis } = await import('@upstash/redis')
  return new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! })
}

/** false if this sender has sent too many today (20). The address is hashed, never stored. */
export async function addReport(rep: Report, sender: string): Promise<boolean> {
  const r = await redis()
  if (r) {
    const key = `rep:rate:${createHash('sha256').update(sender).digest('hex').slice(0, 16)}:${rep.at.slice(0, 10)}`
    const n = await r.incr(key)
    if (n === 1) await r.expire(key, 60 * 60 * 26)
    if (n > 20) return false
    await r.lpush('reports', rep)
    await r.ltrim('reports', 0, 499)
    return true
  }
  const all = await listReports()
  await fs.mkdir(path.dirname(FILE), { recursive: true })
  await fs.writeFile(FILE, JSON.stringify([rep, ...all].slice(0, 500)))
  return true
}

export async function listReports(): Promise<Report[]> {
  const r = await redis()
  if (r) return (await r.lrange<Report>('reports', 0, 499)) ?? []
  try { return JSON.parse(await fs.readFile(FILE, 'utf8')) } catch { return [] }
}
