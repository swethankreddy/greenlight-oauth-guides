import { z } from 'zod'

/**
 * A guide is a set of statements. Every statement cites evidence IDs:
 *   S# = a source page the pipeline actually fetched and read
 *   A# = an observation from a real browser attempt
 * The evidence label (tested / sourced / uncertain) is never written by the model.
 * It is computed in code from which cited IDs really exist. See lib/evidence.ts.
 */

export const Item = z.object({
  text: z.string(),
  ev: z.array(z.string()).describe('Evidence IDs that support this statement, e.g. ["S2","A1"]. Empty if none.'),
  unsure: z.boolean().describe('true if sources conflict, are vague, or this is an inference'),
})
export type Item = z.infer<typeof Item>

export const Step = Item.extend({
  title: z.string(),
  owner: z.enum(['agent', 'you', 'wait']).describe('agent = an AI agent can do it; you = needs the human (login, legal, payment, judgement); wait = waiting on the provider'),
  minutes: z.number().describe('Rough hands-on minutes for this step; 0 for wait steps'),
})
export type Step = z.infer<typeof Step>

export const Tier = Item.extend({
  use_case: z.string().describe('What the agent wants to do, e.g. "Sign in + basic profile", "Read and send email", "Manage company page posts"'),
  scopes: z.string().describe('Scope names or permission products for this tier'),
  access: z.enum(['self-serve', 'review required', 'partner-gated', 'unclear']),
})
export type Tier = z.infer<typeof Tier>

export const Blocker = Item.extend({
  fix: z.string().describe('What to do if this blocks you'),
})

/** What the model must return in the synthesis call. */
export const Draft = z.object({
  app_name: z.string(),
  company: z.string(),
  supports_oauth: z.enum(['yes', 'no', 'unclear']),
  difficulty: z.number().describe('1 = self-serve in an hour ... 5 = partner-gated or likely rejection'),
  band: z.enum(['self-serve', 'self-serve, review only for listing', 'review required', 'partner-gated', 'unclear']),
  one_liner: z.string().describe('One plain sentence: how hard is this and why'),
  tiers: z.array(Tier).describe('Access tiers from easiest to hardest: which use cases/scopes are self-serve vs need review vs partner approval'),
  headline_tier: z.string().describe('The use_case of the tier the headline difficulty/time describes (what a typical AI agent acting on user data needs)'),
  hands_on_min: z.number().describe('Total hands-on minutes, low estimate'),
  hands_on_max: z.number().describe('Total hands-on minutes, high estimate'),
  wait_min_days: z.number().describe('Provider wait before real users can connect, low estimate (0 if none)'),
  wait_max_days: z.number(),
  wait_basis: Item.describe('Where the wait estimate comes from'),
  next_step: z.string().describe('The single first action the developer should take now'),
  steps: z.array(Step),
  requirements: z.array(Item).describe('Things the provider requires: verified domain, privacy policy, demo video, business entity, etc.'),
  nuances: z.array(Item).describe('Gotchas: scope tiers, user caps before verification, token expiry, sandbox vs production, regional rules'),
  agent_can: z.array(z.string()),
  you_must: z.array(z.string()),
  blockers: z.array(Blocker),
  open_questions: z.array(z.string()).describe('What could not be verified and how the developer could find out'),
})
export type Draft = z.infer<typeof Draft>

export const Source = z.object({ id: z.string(), url: z.string(), title: z.string(), ok: z.boolean(), status: z.number().optional(), read_via: z.enum(['fetch', 'browser']).optional(), official: z.boolean().optional(), chars: z.number(), accessed_at: z.string() })
export type Source = z.infer<typeof Source>

export const Attempt = z.object({
  id: z.string(),
  url: z.string(),
  final_url: z.string(),
  title: z.string(),
  login_wall: z.boolean(),
  observation: z.string(),
  shot: z.string().optional().describe('screenshot id'),
  via: z.string(),
  at: z.string(),
})
export type Attempt = z.infer<typeof Attempt>

export type Kind = 'tested' | 'sourced' | 'uncertain'

export type Guide = Draft & {
  slug: string
  input: string
  generated_at: string
  mode: 'live' | 'library'
  model: string
  developer_portal_url: string
  sources: Source[]
  attempts: Attempt[]
  checks: { downgraded: number; notes: string[] }
  human_review?: { by: string; at: string; notes: string[] }
}
