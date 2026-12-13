import { all, read, write, dir, lib, mergeFamily, byKey } from './geometry.mjs'
import { mkdirSync } from 'node:fs'
const shapes = read(process.argv[2])
const groups = Object.groupBy(all, (r) => shapes[r.key].shape)
const models = {},
  looks = {},
  materials = {},
  palette = {}
for (const d of ['shared', 'finishes']) mkdirSync(dir + d, { recursive: true })
for (const rows of Object.values(groups)) {
  for (const row of rows) palette[row.key] = shapes[row.key].palette
  if (rows.length === 1) continue
  const { key, refs, ...model } = await mergeFamily(rows, materials)
  models[key] = model
  for (const [i, r] of rows.entries()) looks[r.key] = { key, slots: refs[i] }
  if (model.slots > 12) console.log('Complex', byKey.get(key).name, model.slots)
}
console.log(
  'Families, looks, materials',
  ...[models, looks, materials].map((x) => Object.keys(x).length),
)
write(lib + 'oak-finishes.json', { models, looks, materials, palette })
// Rebuild native layouts and their inspector choices from the same input batch.
await import('./windows.mjs')
