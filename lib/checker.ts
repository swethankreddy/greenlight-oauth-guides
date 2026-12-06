import { z } from 'zod'
import { structured, FAST } from './gemini'

/**
 * The claim checker: judges each statement ONLY against the evidence text it cites.
 * Shared by the pipeline (lib/pipeline.ts) and the checker eval (scripts/eval-checker.ts),
 * so the eval measures exactly the code that runs in production.
 */
export const Verdicts = z.object({ results: z.array(z.object({ n: z.number(), supported: z.enum(['yes', 'partly', 'no']), why: z.string() })) })
export type Verdict = z.infer<typeof Verdicts>['results'][number]
export type Statement = { text: string; ev: string[] }

export const EVIDENCE_CHARS = 14000 // the whole page as fetched (fetchPage keeps 14000). At 9000, 5 of 6 true claims backed by later text were wrongly downgraded (data/evals).

export function checkPrompt(statements: Statement[], text: Map<string, string>) {
  const used = [...new Set(statements.flatMap((s) => s.ev))]
  return `Fact-check each statement ONLY against the evidence it cites. Answer yes (clearly supported), partly (supported in part or loosely), or no (not supported by the cited text).

EVIDENCE:
${used.map((id) => `### ${id}\n${(text.get(id) ?? '').slice(0, EVIDENCE_CHARS)}`).join('\n\n')}

STATEMENTS:
${statements.map((s, n) => `${n}. [cites ${s.ev.join(', ')}] ${s.text}`).join('\n')}`
}

/**
 * "Tested" means a browser saw it, not that the docs said it. A claim citing both docs (S#) and a browser attempt
 * (A#) can pass the normal check on the docs alone, so claims that cite an A# are judged again against ONLY the
 * attempt text. Unless that says "yes", the A# citations are dropped: the claim falls back to sourced (or uncertain
 * if nothing else is cited). Returns the claims' new evidence lists, by index.
 */
export async function testedPass(statements: Statement[], attemptText: Map<string, string>): Promise<{ n: number; ev: string[]; why: string }[]> {
  const idx = statements.map((s, n) => ({ s, n })).filter(({ s }) => s.ev.some((id) => attemptText.has(id)))
  if (!idx.length) return []
  const only = idx.map(({ s }) => ({ text: s.text, ev: s.ev.filter((id) => attemptText.has(id)) }))
  const v = await judge(only, attemptText)
  return v.filter((r) => r.supported !== 'yes' && idx[r.n]).map((r) => ({ n: idx[r.n].n, ev: idx[r.n].s.ev.filter((id) => !attemptText.has(id)), why: r.why }))
}

export async function judge(statements: Statement[], text: Map<string, string>): Promise<Verdict[]> {
  if (!statements.length) return []
  const v = await structured(Verdicts, checkPrompt(statements, text), FAST())
  return v.results
}
