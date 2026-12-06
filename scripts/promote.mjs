// Copy generated guides from .data into the committed library (data/library + data/shots).
// Usage: npm run promote -- notion slack
import { promises as fs } from 'fs'
for (const slug of process.argv.slice(2)) {
  const g = JSON.parse(await fs.readFile(`.data/guides/${slug}.json`, 'utf8'))
  g.mode = 'library'
  for (const a of g.attempts) if (a.shot) await fs.copyFile(`.data/shots/${a.shot}.jpg`, `data/shots/${a.shot}.jpg`).catch(() => console.log('missing shot', a.shot))
  const prev = await fs.readFile(`data/library/${slug}.json`, 'utf8').then(JSON.parse).catch(() => null)
  if (prev?.human_review) g.human_review = prev.human_review
  await fs.writeFile(`data/library/${slug}.json`, JSON.stringify(g, null, 2) + '\n')
  console.log('promoted', slug)
}
