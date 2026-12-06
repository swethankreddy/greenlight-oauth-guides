// Run the live pipeline for one or more apps against the local dev server and print progress.
// Usage: npm run generate -- "Notion" "Slack" ...
const base = process.env.BASE || 'http://localhost:5571'
for (const app of process.argv.slice(2)) {
  console.log(`\n=== ${app} ===`)
  const r = await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app, fresh: !!process.env.FRESH }) })
  if (r.headers.get('content-type')?.includes('application/json')) { const j = await r.json(); console.log(j.cached ? `  reused /g/${j.cached} (${j.generated_at.slice(0, 10)}; FRESH=1 to regenerate)` : `  ERROR ${j.error}`); continue }
  const dec = new TextDecoder(); let buf = ''
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true }); let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const e = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)
      if (e.type === 'step') console.log(`  [${e.status}] ${e.id}${e.detail ? ': ' + e.detail : ''}`)
      else if (e.type === 'source') console.log(`    ${e.source.id} ${e.source.ok ? 'ok ' : 'BAD'} ${e.source.url}`)
      else if (e.type === 'attempt') console.log(`    ${e.attempt.id} ${e.attempt.final_url} login_wall=${e.attempt.login_wall}`)
      else if (e.type === 'guide') console.log(`  -> /g/${e.slug}`)
      else if (e.type === 'error') console.log(`  ERROR ${e.message}`)
    }
  }
}
