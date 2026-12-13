import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { modelMetadataSchema } from '../../apps/editor/lib/model-assets/contracts'
import { inspectModel } from '../../apps/editor/lib/model-assets/inspect'
import { initialTaxonomy } from '../../apps/editor/lib/model-assets/taxonomy'

const dir = 'apps/editor/public/backlot/season/'
const models = []
const seen = new Set<string>()
for (const file of readdirSync(dir)
  .filter((f) => f.endsWith('.glb'))
  .sort()) {
  const key = file.slice(0, -4)
  const { name, englishName, category, tags, mounting, surface, origin } = JSON.parse(
    readFileSync(`../outputs/season/${key}.meta.json`, 'utf8'),
  )
  if (!initialTaxonomy.nodes.some((n) => n.id === category)) throw Error(category)
  const metadata = modelMetadataSchema.parse({
    name,
    englishName: englishName.replace(/\s+\d+$/, '').replace(/^Food /, ''),
    category,
    tags,
    mounting,
  })
  const bytes = readFileSync(dir + file)
  const hash = createHash('sha256').update(bytes).digest('hex')
  const facts = await inspectModel(bytes)
  const thumb = await sharp(`${dir + key}.webp`)
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer()
  if (
    !thumb.some((n) => n > 180) ||
    !thumb.includes(0) ||
    facts.warnings.length ||
    seen.has(hash) ||
    seen.has(name)
  )
    throw Error(`${key} ${facts.warnings}`)
  seen.add(name)
  seen.add(hash)
  models.push({ key, metadata, surface, hash, bytes: bytes.length, facts, origin })
}
writeFileSync('apps/editor/lib/model-assets/season.json', `${JSON.stringify(models, null, 2)}\n`)
console.log(
  models.length,
  models.reduce((sum, m) => sum + m.bytes, 0),
  models.filter((r) => r.origin).length,
)
console.log(
  Object.fromEntries(
    Object.entries(Object.groupBy(models, (m) => m.metadata.category)).map(([k, a]) => [
      k,
      a?.length,
    ]),
  ),
)
