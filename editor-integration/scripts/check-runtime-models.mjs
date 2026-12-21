import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

function read(path) {
  const data = readFileSync(join('apps/editor/public', path))
  assert.equal(data.readUInt32LE(8), data.length)
  const end = 20 + data.readUInt32LE(12)
  const json = JSON.parse(data.toString('utf8', 20, end))
  const bin = data.subarray(end + 8)
  assert.equal(bin.length, data.readUInt32LE(end))
  return { json, bin }
}
function range(bin, v) {
  const start = v.byteOffset ?? 0
  assert(start >= 0 && start + v.byteLength <= bin.length)
  return bin.subarray(start, start + v.byteLength)
}
const { models } = JSON.parse(
  readFileSync(process.argv[2] || 'apps/editor/build/candidate.json', 'utf8'),
)
let count = 0,
  images = 0,
  normalized = 0
for (const [path, variants] of Object.entries(models)) {
  for (const [kind, url] of Object.entries(variants)) {
    const original = read(path),
      variant = read(url)
    const indices = new Set(original.json.images.map((i) => i.bufferView))
    const a = original.json.bufferViews,
      b = variant.json.bufferViews
    assert.equal(a.length, b.length)
    for (let i = 0; i < a.length; i++) {
      for (const [v, w] of [
        [a[i], b[i]],
        [a[i].extensions?.EXT_meshopt_compression, b[i].extensions?.EXT_meshopt_compression],
      ]) {
        if (!v || v.buffer !== 0) continue
        const x = range(original.bin, v),
          y = range(variant.bin, w)
        if (indices.has(i) && v === a[i] && !x.equals(y)) {
          const before = sharp(x, { ignoreIcc: true }),
            after = sharp(y)
          const m = await before.metadata(),
            n = await after.metadata()
          assert.equal(m.hasAlpha, n.hasAlpha)
          if (kind === 'full') {
            assert.equal(m.width, n.width)
            assert.equal(m.height, n.height)
            assert(
              (await before.raw().toBuffer()).equals(await after.raw().toBuffer()),
              path + ' #' + i,
            )
            normalized++
          } else {
            assert(n.width <= 256 && n.height <= 256)
          }
          images++
          w.byteLength = v.byteLength
        } else assert(x.equals(y), path + ' geometry #' + i)
        delete v.byteOffset
        delete w.byteOffset
      }
    }
    variant.json.buffers[0].byteLength = original.json.buffers[0].byteLength
    assert.deepEqual(variant.json, original.json)
    count++
  }
}
assert(count > 0 && images > 0 && normalized > 0)
console.log({ models: Object.keys(models).length, variants: count, images, normalized })
