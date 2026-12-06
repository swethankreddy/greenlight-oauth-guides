# Greenlight: OAuth app setup & approval guides

Type an app name or website. An agent researches it, tries the developer portal in a real browser, and writes a shareable guide to getting that app's OAuth app ready and approved. Every claim is labelled **tested**, **sourced** or **uncertain**.

Built for the Composio APM (Integrations) take-home, in about 8 hours (the brief's budget is 6–8), with AI coding agents doing much of the typing. Not an official Composio product.

**Live:** https://greenlight.swethank.com · **Library:** `/` · **Live generation:** `/generate` (try an app that isn't in the library) · **How labels work:** `/method` · **Ops view:** `/ops` · **Evidence and checks:** [docs/EVIDENCE.md](docs/EVIDENCE.md)

## The problem

Before an agent's users can connect Gmail or Xero, the developer often needs **their own OAuth app**: the toolkit has no managed app (203 of Composio's 339 OAuth toolkits) or they've outgrown it. Creating the app takes minutes. What hurts is **not knowing**: is there a review, how long, what gets rejected, which scopes trigger a security assessment?

So every guide leads with **difficulty** (1 = self-serve in an hour, 5 = partner-gated), **two separate times** (your hands-on work, and the provider's wait), and **one next action**. Below that: access tiers, steps marked **agent** / **you** / **wait**, gotchas, what couldn't be verified, a **setup kit** (portal field values, minimum scopes with review justifications, an `.env` template), and the last step of connecting it in Composio. Each guide is a page, Markdown and JSON, so a person can share it and a coding agent can read it.

## Why this matters for Composio

Every toolkit without a managed OAuth app is supply Composio's own team has to research, register, get approved and keep working. Greenlight is that **research, setup and QA step**, built as a pipeline:
- **Supply:** one input gives a guide and a setup kit in about a minute, so the 192 bring-your-own toolkits without a guide are a throughput problem, not a research project.
- **Health of supply:** guides go stale when providers change. Signed-in walks caught real drift (Google renamed its consent screen; Slack moved its app settings). A daily cron re-reads the 303 official pages the library cites, with no model, and flags guides whose sources changed or died. `/ops` shows which guides fall below a stated bar, and why.
- **Manual today, automated next:** walks need a person to sign in, and spot-checks need a person to find the exact quote. Both are saved as data the pipeline and evals reuse. Next: regenerate flagged guides automatically, and accept a new version only if it keeps the facts a person verified.

## Scope, and why

I spent the effort on **trustworthy guidance**, not guide count: a wrong "1 hour, self-serve" costs a developer weeks.

- **Library and live generation are one pipeline**, so every fix improves both.
- **59 guides of the brief's 100-app goal.** Five are spot-checked by hand and span easy to hard: Notion (1/5), LinkedIn (2/5), Slack (3/5), Gmail and Shopify (4/5). The other 54 are auto-generated and labelled that way. I stopped at 59 to keep Gemini spend down (about $0.10 a guide) and put the time into checking. In hindsight the picks were too popular: 45 of the 59 already have a Composio-managed app, so the next guides should be bring-your-own toolkits (`/ops` orders that queue).
- **Signed-in walks for three apps** (Slack, Notion, Gmail), with throwaway accounts. They turned steps behind login from *sourced* into *tested*. Test apps were created; nothing was installed, published or submitted.
- **Not done, on purpose:** completing provider approvals (out of the brief's scope), walking every portal, automating sign-in.

## Key decisions

| Decision | Why |
|---|---|
| **The model cites, code labels.** Statements cite `S#` (a page read) or `A#` (browser seen). Tested = browser evidence alone supports it; sourced = a page does; otherwise uncertain. | The model can't call its own claim tested. |
| **A second model checks every claim** against the text it cites, and invented citations are dropped. | A confident wrong guide is worse than an honest one with gaps. |
| **Agents attempt the real portal** and stop at sign-in. Signed-in walks run only on my Mac, with a person approving each step. | Credentials, terms and submissions stay with a person. |
| **Access tiers by use case**, with the headline describing what an AI agent acting on user data needs. | LinkedIn first came out a flat 1/5: posting is self-serve, but company pages need review and Sales Navigator is partner-gated. |
| **Runs are recorded and replayable**, and offered if a live run fails. | A provider outage can't sink a demo. |

## What checking found

Detail, tables and the full list: [docs/EVIDENCE.md](docs/EVIDENCE.md).

- **The checker works on what it sees:** 54/54 false claims caught, 0/51 true claims wrongly downgraded (35 hand-written claims, 3 runs). Spot-checks by exact quote confirmed 7/7 claims on the first guides.
- **It can't see what's missing.** A review pass found the spot-checked Slack guide rated a multi-workspace agent 1/5 and missed Slack's 2025 limit for unlisted apps (history reads at 1 request a minute). The pipeline never read that page. Corrected by hand to 3/5, and the fact joined a key-fact list (20 verified facts; the current guides state 18).
- **The walks found a labelling bug in my own rule:** claims the browser had only partly seen were labelled tested. Fixed library-wide, 81 tested claims became 35. Totals: **35 tested, 1,051 sourced, 207 uncertain**.

## Run locally

```bash
cp .env.example .env.local     # add GEMINI_API_KEY (Google AI Studio); leave the Upstash vars empty locally
npm install
npm run dev                    # http://localhost:5571
npm run generate -- "Notion"   # optional: run the pipeline from the CLI (FRESH=1 to skip reuse)
npm run promote -- notion      # copy a generated guide into the committed library
npm run eval                   # claim-checker eval
npm run eval:facts             # key-fact eval of the spot-checked guides
npm run monitor                # source change monitor (also a daily Vercel cron)
```

Optional: `BROWSERBASE_API_KEY` / `BROWSERBASE_PROJECT_ID` (hosted browser, needed on Vercel), `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (store live guides), `MAX_GENERATIONS_PER_DAY` (cost guard). **No credentials are committed**; `.env*` is git-ignored.

## Limitations

- **Only 3 of 59 guides have signed-in evidence, and 54 are not spot-checked by a person.** Elsewhere the labels are the only check.
- **The checks can't see what's missing**, and **the checker is a model too**: it catches unsupported claims, not every subtle misreading, and its eval set is small and written by me.
- **Fetched pages are untrusted input.** A page could carry instructions aimed at the writer model, and the checker would pass a claim that faithfully matches a poisoned page. Next: screen pages for injected instructions first.
- **Meta and TikTok block automated reading.** Those guides lean on third-party pages, labelled as such.
- **The headline isn't recomputed when the checker downgrades the claim it rests on**; the guide shows "headline unconfirmed" instead (12 library guides).
- **Live generation is capped at 15 runs a day** (cost guard). If the cap is hit, the page offers a recorded run, clearly labelled.
