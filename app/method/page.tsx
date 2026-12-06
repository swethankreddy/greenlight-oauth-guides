import Link from 'next/link'
import { libraryGuides } from '@/lib/store'
import { tally } from '@/lib/evidence'
import Icon from '@/components/Icon'

export const metadata = { title: 'How it works · Greenlight' }
export const dynamic = 'force-dynamic'

export default async function Method() {
  const lib = await libraryGuides()
  const reviewed = lib.filter((g) => g.human_review)
  return (
    <main className="narrow prose" style={{ paddingTop: 56 }}>
      <h1 style={{ fontSize: 'clamp(32px,4vw,48px)' }}>The agent investigates. The evidence decides the label.</h1>
      <p className="lead" style={{ marginTop: 18 }}>Greenlight answers one question for a developer about to ship an AI agent: <b>what will it take to get my own OAuth app for this provider ready for real users?</b> That means how hard, how long (your work vs. waiting on the provider), what can block you, and what an agent can do for you.</p>

      <h2>The problem I focused on</h2>
      <p>Clicking through a developer portal takes minutes. The real pain is <b>not knowing</b>: whether there’s an app review, how long it takes, what gets apps rejected, and which scopes trigger extra checks. So every guide leads with <b>two separate numbers</b>, hands-on time and provider wait, and a single “do this first” action. Everything else supports those.</p>
      <p>I scoped the developer to someone who needs <b>their own</b> OAuth app. That’s either because the toolkit has no managed app (203 of Composio’s 339 OAuth toolkits) or because they’ve outgrown the managed app (branding, scopes, quota). That is the person who hits provider review.</p>

      <h2>How a guide is made</h2>
      <div className="tscroll"><table className="steps-t"><tbody>
        <tr><th>1 · Identify</th><td>Gemini with Google Search finds the app, company, developer portal and official OAuth / app-review docs.</td></tr>
        <tr><th>2 · Research</th><td>A second grounded search covers review rules, timelines, rejection reasons and test-user modes. These notes guide the writer, but <b>cannot be cited</b>.</td></tr>
        <tr><th>3 · Read</th><td>Up to 16 candidate pages are fetched: the model's official links, pages Google Search returned, and pages listed in the provider's <code>llms.txt</code> (an index of real doc pages some providers publish for agents). The first 10 readable ones are kept and each becomes a source <code>S1…S10</code>. A link that doesn't exist is replaced by the matching <code>llms.txt</code> page. Docs drawn by JavaScript are read in the browser. Sign-in pages are left to the browser attempt. Sites that block automated reading are respected, and every unreadable page shows why.</td></tr>
        <tr><th>4 · Try</th><td>A real browser (Browserbase in production, Chrome locally) opens the developer portal. It records the URL it lands on, headings, buttons, any sign-in wall, and a screenshot. These become attempts <code>A1, A2</code>. It never types credentials.</td></tr>
        <tr><th>5 · Write</th><td>The writer model fills a fixed schema. Every statement must list the IDs that support it.</td></tr>
        <tr><th>6 · Check</th><td>A second model pass fact-checks each statement against the text it cites. Unsupported claims are downgraded to uncertain, and the guide says what changed.</td></tr>
      </tbody></table></div>

      <h2>The setup kit</h2>
      <p>Each guide has a <b>setup kit</b>: the values to paste into the developer portal (fields, redirect URIs, the minimum scopes with a justification for each, review-form drafts, a demo-video shot list, a privacy-policy checklist and an <code>.env</code> template). It is drafted <b>only from the guide</b>, so it adds no new facts. Code checks every scope against the guide’s text: a scope the guide never names is marked <span className="chip uncertain"><Icon name="alert" size={12} />not in guide</span>, and a scope the guide warns about shows that warning. Anything only you know stays a <code>{'{{PLACEHOLDER}}'}</code>.</p>

      <h2>Where this fits in Composio</h2>
      <p>A Composio customer meets OAuth app review only when Composio has <b>no managed OAuth app</b> for a toolkit, or when they outgrow the managed one. Each guide says which case applies, from a snapshot of Composio’s toolkit catalogue (checked 2026-12-06 with the Composio CLI). Of 2,154 toolkits, 136 use OAuth with a Composio-managed app and <b>203 use OAuth where the customer must bring their own</b>. Those 203 are who these guides are for.</p>

      <h2>How labels work</h2>
      <p>The model never writes “tested” or “sourced”. The label is <b>computed in code</b> from what each statement cites:</p>
      <ul>
        <li><span className="chip tested">tested</span> cites an attempt (<code>A#</code>) and a second check confirms the browser evidence <i>alone</i> supports it. A claim the docs back but the browser only partly saw is labelled by its docs instead.</li>
        <li><span className="chip sourced">sourced</span> cites a fetched page (<code>S#</code>) that we really read.</li>
        <li><span className="chip uncertain">uncertain</span> cites nothing that exists, is marked unsure by the writer, or failed the check.</li>
      </ul>
      <p>Citations to IDs that don’t exist are removed before labelling. So a confident-sounding claim with no real evidence always shows up as uncertain.</p>

      <h2>Where the agent stops</h2>
      <p>The agent stops at sign-in, legal acceptance, payment, CAPTCHA, and anything that submits an application on your behalf. Those steps are always marked <span className="owner you">you</span>. What it can do (find the right pages, pre-fill fields, choose minimum scopes, draft review justifications, track status) is marked <span className="owner agent">agent can</span>.</p>

      <h2>Checking the guidance</h2>
      {reviewed.length ? <>
        <p>Each library guide was generated by the same pipeline. Then one or two key claims per app were spot-checked by fetching the official page again and finding the exact supporting sentence. I also measured the checker on 35 claims (17 true, 18 false, including subtle half-truths and true facts cited to the wrong page), 3 runs each: it caught <b>54/54</b> false claims and wrongly downgraded <b>0/51</b> true ones. An earlier version that saw only the first 9,000 characters of each page wrongly downgraded 5 true claims, so it now reads the first 14,000 characters, which covers most doc pages.</p>
        <div className="tscroll"><table><thead><tr><th>App</th><th>Evidence</th><th>What the spot-check found</th></tr></thead><tbody>
          {reviewed.map((g) => { const t = tally(g); return <tr key={g.slug}><td><Link href={`/g/${g.slug}`} style={{ textDecoration: 'underline' }}>{g.app_name}</Link></td><td className="small">{t.tested} tested · {t.sourced} sourced · {t.uncertain} uncertain</td><td className="small">{g.human_review!.notes.join(' ')}</td></tr> })}
 </tbody></table></div>
      </> : <p className="muted">The verification report appears here once library guides have been checked by hand.</p>}

      <h2>Limitations</h2>
      <ul>
        <li>Browser attempts on the public site stop at sign-in. Slack, Notion and Gmail also have a <b>signed-in walk</b>: a supervised run with a throwaway test account on the maintainer's Mac, which created test apps but never installed, published or submitted anything. Other guides' steps behind login are still <i>sourced</i>, not tested.</li>
        <li>Review timelines are rarely stated officially. Community reports are labelled as such and usually end up uncertain.</li>
        <li>The checker is itself a model. It catches unsupported claims, not every subtle misreading.</li>
        <li>Provider rules change. Every source shows the date it was read, and guides can be regenerated.</li>
      </ul>
    </main>
  )
}
