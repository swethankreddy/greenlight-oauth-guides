// Run the source change monitor locally and save the result to data/monitor/state.json (the committed baseline).
// Usage: npm run monitor
import { libraryGuides } from '../lib/store'
import { sweep, watchList, drift } from '../lib/monitor'
const watch = watchList(await libraryGuides())
const s = await sweep([...watch.keys()], 30 * 60_000)
const d = drift(s, watch)
console.log(`checked ${s.last_sweep?.checked} of ${d.watched} pages in ${Math.round((s.last_sweep?.ms ?? 0) / 1000)} s`)
console.log(`changed since their guide was written: ${d.changed.length}; not loading: ${d.dead.length}`)
for (const x of d.dead) console.log('  dead', x.status, x.url, x.guides.map((g) => g.slug).join(','))
for (const x of d.changed) console.log('  changed', Math.round(x.change * 100) + '%', x.url, x.guides.map((g) => g.slug).join(','))
