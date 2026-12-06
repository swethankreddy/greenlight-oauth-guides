// Turn signed-in walk screenshots into publishable JPEGs: crop account banners, blur anything that identifies the
// test app or the account (client IDs, authorization URLs, signed-in email). Input folder is passed as the first arg.
// Usage: node scripts/walk-shots.mjs <folder-with-pngs>
import sharp from 'sharp'
import { promises as fs } from 'fs'

const IN = process.argv[2]
if (!IN) { console.error('usage: node scripts/walk-shots.mjs <folder>'); process.exit(1) }
const GOOGLE_TOP = 167 // trial banner, top bar with the account avatar, billing notice

// [output id, input file, crop {top,height}?, blur boxes [x,y,w,h] in input pixels]
const JOBS = [
  ['walk-slack-1', 'slack-01-create-dialog', null, []],
  ['walk-slack-2', 'slack-05-scopes-step', null, []],
  ['walk-slack-3', 'slack-10-after-create', null, []],
  ['walk-slack-4', 'slack-21-saved', null, []],
  ['walk-slack-5', 'slack-22-distribution-after-redirect', null, [[281, 487, 282, 122], [281, 725, 282, 37]]],
  ['walk-notion-1', 'notion-02-oauth-selected', null, []],
  ['walk-notion-2', 'notion-04-localhost-redirect', null, []],
  ['walk-notion-3', 'notion-06-config', null, [[644, 488, 501, 36], [644, 632, 501, 36]]],
  ['walk-notion-4', 'notion-07-marketplace', { top: 0, height: 860 }, [[0, 778, 250, 70]]],
  ['walk-gmail-1', 'google-1x-audience', { top: GOOGLE_TOP }, []],
  ['walk-gmail-2', 'google-1x-branding', { top: GOOGLE_TOP }, [[300, 458, 470, 26]]],
  ['walk-gmail-3', 'google-22-scopes-classified', { top: GOOGLE_TOP }, []],
  ['walk-gmail-4', 'google-31-http-rejected', { top: GOOGLE_TOP }, []],
]

for (const [id, file, crop, boxes] of JOBS) {
  const src = `${IN}/${file}.png`
  const meta = await sharp(src).metadata()
  // Blur each box by compositing a blurred copy of that region over itself.
  const overlays = await Promise.all(boxes.map(async ([left, top, width, height]) => ({
    input: await sharp(src).extract({ left, top, width, height }).blur(14).toBuffer(), left, top,
  })))
  let img = sharp(await sharp(src).composite(overlays).png().toBuffer())
  if (crop) img = img.extract({ left: 0, top: crop.top, width: meta.width, height: crop.height ?? meta.height - crop.top })
  await img.jpeg({ quality: 82, mozjpeg: true }).toFile(`data/shots/${id}.jpg`)
  console.log(id, '←', file)
}
await fs.mkdir('data/walks', { recursive: true })
