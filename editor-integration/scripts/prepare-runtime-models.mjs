import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const aligned = n => Math.ceil(n / 4) * 4
const digest = data => createHash('sha256').update(data).digest('hex').slice(0, 20)
const meshopt = view => view.extensions?.EXT_meshopt_compression

// Rewrite image ranges only. Meshopt offsets address the physical BIN chunk,
// while their parent views often address a separate, virtual fallback buffer.
export async function deriveModel(source, preview = false) {
  if (source.readUInt32LE(0) !== 0x46546c67 || source.readUInt32LE(4) !== 2) return
  const end = 20 + source.readUInt32LE(12)
  const doc = JSON.parse(source.toString('utf8', 20, end))
  const bin = source.subarray(end + 8)
  if (!doc.images?.length || doc.buffers.some(b => b.uri) ||
      doc.images.some(i => i.uri) || bin.length !== source.readUInt32LE(end)) return
  const edits = []
  const views = doc.bufferViews
  for (const image of doc.images) {
    const view = views[image.bufferView]
    if (view.buffer !== 0 || meshopt(view)) continue
    const start = view.byteOffset ?? 0
    const bytes = bin.subarray(start, start + view.byteLength)
    if (!['image/png', 'image/jpeg'].includes(image.mimeType)) continue
    const png = image.mimeType === 'image/png'
    if (!preview && (!png || bytes[24] !== 16)) continue
    const bitmap = sharp(bytes, {ignoreIcc:true})
    if (preview) bitmap.resize({width:256,height:256,fit:'inside',withoutEnlargement:true})
    const encoded = await (png ? bitmap.png({adaptiveFiltering:true}) : bitmap.jpeg({quality:88})).toBuffer()
    if (encoded.length >= bytes.length) continue
    edits.push({view, start, end:start+aligned(bytes.length), encoded})
  }
  if (!edits.length) return
  edits.sort((a,b) => a.start-b.start)
  const parts = []
  let pos = 0
  for (const e of edits) {
    if (e.start < pos || e.end > bin.length || e.start % 4) return
    parts.push(bin.subarray(pos, e.start), e.encoded, Buffer.alloc(aligned(e.encoded.length)-e.encoded.length))
    pos = e.end
  }
  parts.push(bin.subarray(pos))
  for (const v of views.flatMap(v => [v,meshopt(v)])) {
    if (!v || v.buffer !== 0) continue
    const offset = v.byteOffset ?? 0
    let delta = 0
    for (const e of edits) {
      if (offset >= e.end) delta += aligned(e.encoded.length) - (e.end-e.start)
      else if (v !== e.view && offset+v.byteLength > e.start) return
    }
    v.byteOffset = offset+delta
  }
  for (const e of edits) e.view.byteLength = e.encoded.length
  const binary = Buffer.concat(parts)
  doc.buffers[0].byteLength = binary.length
  const json = Buffer.from(JSON.stringify(doc))
  const header = Buffer.from(source.subarray(0,20))
  header.writeUInt32LE(28+aligned(json.length)+binary.length,8)
  header.writeUInt32LE(aligned(json.length),12)
  const chunk = Buffer.from(source.subarray(end,end+8))
  chunk.writeUInt32LE(binary.length,0)
  return Buffer.concat([header,json,Buffer.alloc(aligned(json.length)-json.length,32),chunk,binary])
}

export async function prepareModels(root) {
  const target = join(root,'runtime')
  mkdirSync(target,{recursive:true})
  const manifest = {}
  const revision = digest(readFileSync(fileURLToPath(import.meta.url)))
  for (const name of readdirSync(join(root,'oak'),{recursive:true}).sort()) {
    if (!name.endsWith('.glb')) continue
    const path = join(root,'oak',name)
    if (statSync(path).size < 2_000_000) continue
    const source = readFileSync(path)
    const id = digest(Buffer.concat([Buffer.from(revision),source]))
    const versions = {}
    for (const variant of ['full','preview']) {
      const file = id+'-'+variant+'.glb'
      const output = join(target,file)
      if (!existsSync(output)) {
        const bytes = await deriveModel(source,variant==='preview')
        if (!bytes || bytes.length >= source.length) continue
        writeFileSync(output,bytes)
      }
      versions[variant] = '/backlot/runtime/'+file
    }
    if (Object.keys(versions).length) manifest['/backlot/oak/'+name.split(sep).join('/')] = versions
  }
  return manifest
}
