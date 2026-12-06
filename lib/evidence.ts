import type { Guide, Item, Kind } from './schema'

/** The one rule that decides a label. The model cannot set it directly. */
export function kindOf(item: Pick<Item, 'ev' | 'unsure'>, g: Pick<Guide, 'sources' | 'attempts'>): Kind {
  if (item.unsure) return 'uncertain'
  const ids = new Set(item.ev)
  const tested = g.attempts.some((a) => ids.has(a.id))
  if (tested) return 'tested'
  const sourced = g.sources.some((s) => s.ok && ids.has(s.id))
  if (sourced) return 'sourced'
  return 'uncertain'
}

/** Drop citations that point at nothing real; count what changed. */
export function sanitize(g: Guide): Guide {
  const real = new Set([...g.sources.filter((s) => s.ok).map((s) => s.id), ...g.attempts.map((a) => a.id)])
  let dropped = 0
  const fix = <T extends Item>(it: T): T => {
    const ev = it.ev.filter((id) => real.has(id))
    dropped += it.ev.length - ev.length
    return { ...it, ev }
  }
  const out: Guide = {
    ...g,
    wait_basis: fix(g.wait_basis),
    tiers: (g.tiers ?? []).map(fix),
    steps: g.steps.map(fix),
    requirements: g.requirements.map(fix),
    nuances: g.nuances.map(fix),
    blockers: g.blockers.map(fix),
  }
  if (dropped) out.checks = { ...out.checks, notes: [...out.checks.notes, `Removed ${dropped} citation(s) that pointed at a source or attempt that does not exist.`] }
  return out
}

export function allItems(g: Guide): { where: string; item: Item }[] {
  return [
    { where: 'wait', item: g.wait_basis },
    ...(g.tiers ?? []).map((item) => ({ where: 'tier', item })),
    ...g.steps.map((item) => ({ where: 'step', item })),
    ...g.requirements.map((item) => ({ where: 'requirement', item })),
    ...g.nuances.map((item) => ({ where: 'nuance', item })),
    ...g.blockers.map((item) => ({ where: 'blocker', item })),
  ]
}

export function tally(g: Guide) {
  const t = { tested: 0, sourced: 0, uncertain: 0 }
  for (const { item } of allItems(g)) t[kindOf(item, g)]++
  return t
}

/**
 * Why the headline (difficulty, wait) may be wrong, or null. Deterministic: the headline rests on the headline tier
 * and on "no review needed" claims, so if the checker left either uncertain, the headline must say so.
 */
export function headlineDoubt(g: Guide): string | null {
  const tier = g.tiers?.find((t) => t.use_case === g.headline_tier)
  if (tier && kindOf(tier, g) === 'uncertain') return `The access tier this rating describes (“${g.headline_tier}”) is not confirmed by a source.`
  // Only an easy rating rests on "no review needed"; "no review SLA" is about timing, not whether review exists.
  const noReview = g.difficulty <= 2 && allItems(g).find(({ item }) => kindOf(item, g) === 'uncertain' && /\bno (app )?(review|approval|verification)\b(?! (sla|time|timeline|deadline))|without (any )?(app )?(review|approval|verification)/i.test(item.text))
  if (noReview) return 'The guide says no review is needed, but the checker could not confirm that claim.'
  return null
}
