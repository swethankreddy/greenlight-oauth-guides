import { promises as fs } from 'fs'
import path from 'path'
import type { Attempt } from './schema'

/**
 * Signed-in walks: a person-supervised run through a developer portal with a throwaway test account, on the
 * maintainer's Mac (never on the server). Each step records what the page said and a cleaned-up screenshot
 * (data/shots/walk-*.jpg, IDs and account details blurred). The pipeline adds them as extra A# evidence, so
 * claims about the signed-in portal can be "tested" and the checker verifies them against the recorded text.
 */
type WalkStep = Omit<Attempt, 'id'> & { text: string }

export async function loadWalk(slug: string): Promise<WalkStep[]> {
  if (!/^[a-z0-9-]+$/.test(slug)) return []
  try {
    const w = JSON.parse(await fs.readFile(path.join(process.cwd(), 'data', 'walks', `${slug}.json`), 'utf8'))
    return Array.isArray(w.attempts) ? w.attempts : []
  } catch { return [] }
}
