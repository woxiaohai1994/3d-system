import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { NodeIO, Document, Logger } from '@gltf-transform/core'
import {
  ALL_EXTENSIONS,
  KHRMaterialsUnlit,
  KHRMaterialsEmissiveStrength,
} from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { Matrix3, Matrix4, Vector3, Color } from 'three'
import sharp from 'sharp'

export const app = fileURLToPath(new URL('../../apps/editor/', import.meta.url))
export const dir = app + 'public/backlot/oak/'
export const lib = app + 'lib/model-assets/'
export const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
export const write = (file, data) => writeFileSync(file, JSON.stringify(data) + '\n')
const hash = (data) => createHash('sha256').update(data).digest('hex')
const labels = read(lib + 'oak-labels.json')
export const byKey = new Map()
for (const [cat, entries] of Object.entries(labels))
  for (const { name, keys } of entries) for (const key of keys) byKey.set(key, { name, cat })
export const all = [...read(dir + 'catalog.json'), ...read(dir + 'parts/pieces.json')].filter((x) =>
  byKey.has(x.key),
)
await MeshoptDecoder.ready
const io = new NodeIO()
  .setLogger(new Logger(Logger.Verbosity.ERROR))
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const q = (v) => Math.round(v * 10000)
const hex = (rgb) => new Color().fromArray(rgb).getHexString()
const textures = new Map()
const matInfo = new WeakMap()
function style(mat) {
  if (!mat) return { rgb: [1, 1, 1], r: 1, m: 0, a: 1 }
  if (matInfo.has(mat)) return matInfo.get(mat)
  const [r, g, b, a] = mat.getBaseColorFactor(),
    img = mat.getBaseColorTexture()?.getImage()
  const t = img ? hash(img).slice(0, 20) : undefined
  if (t) textures.set(t, img)
  const result = {
    rgb: [r, g, b],
    unlit: mat.getExtension('KHR_materials_unlit') ? true : undefined,
    emissive: mat.getEmissiveFactor().some((x) => x > 0) ? mat.getEmissiveFactor() : undefined,
    strength: mat.getExtension('KHR_materials_emissive_strength')?.getEmissiveStrength(),
    r: +mat.getRoughnessFactor().toFixed(4),
    m: +mat.getMetallicFactor().toFixed(4),
    a: +a.toFixed(4),
    t,
  }
  matInfo.set(mat, result)
  return result
}
export async function faces(row, detail = false) {
  const file = dir + (row.key.startsWith('piece-') ? 'parts/' : '') + row.key + '.glb'
  const bytes = readFileSync(file)
  if (hash(bytes) !== row.hash) throw Error('Unexpected source ' + row.key)
  const doc = await io.readBinary(bytes)
  const tris = [],
    colors = new Map()
  const { min, max } = row
  const center = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]
  doc
    .getRoot()
    .listScenes()[0]
    .traverse((node) => {
      if (!node.getMesh()) return
      const mat = new Matrix4().fromArray(node.getWorldMatrix()),
        normal = new Matrix3().getNormalMatrix(mat)
      for (const prim of node.getMesh().listPrimitives()) {
        const p = prim.getAttribute('POSITION'),
          n = prim.getAttribute('NORMAL'),
          c = prim.getAttribute('COLOR_0'),
          uv = prim.getAttribute('TEXCOORD_0'),
          indices = prim.getIndices()?.getArray()
        const st = style(prim.getMaterial())
        const vertices = [],
          v = new Vector3(),
          xyz = [],
          rgb = []
        for (let j = 0; j < p.getCount(); j++) {
          v.fromArray(p.getElement(j, xyz)).applyMatrix4(mat)
          const point = v.toArray().map((a, i) => a - center[i]),
            key = point.map(q).join(',')
          if (c) c.getElement(j, rgb)
          const color = hex(st.rgb.map((x, i) => x * (rgb[i] ?? 1)))
          colors.set(color, (colors.get(color) ?? 0) + 1)
          vertices.push(
            detail
              ? {
                  key,
                  point,
                  color,
                  n: n
                    ? v.fromArray(n.getElement(j, xyz)).applyNormalMatrix(normal).toArray()
                    : [0, 1, 0],
                  uv: uv?.getElement(j, []),
                }
              : key,
          )
        }
        for (let j = 0; j < (indices?.length ?? vertices.length); j += 3) {
          const vs = [0, 1, 2].map((i) => vertices[indices ? indices[j + i] : j + i])
          if (detail)
            tris.push({
              key: vs
                .map((x) => x.key)
                .sort()
                .join(';'),
              vs,
              st,
            })
          else tris.push(vs.sort().join(';'))
        }
      }
    })
  if (detail) return tris.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return {
    shape: hash(tris.sort().join(':')),
    palette: [...colors]
      .sort((a, b) => b[1] - a[1])
      .map((x) => x[0])
      .slice(0, 6),
  }
}

// A few backdrop meshes store a different gradient per vertex in each look.
// Pack each distinct colour triple into a padded tile with shared triangle UVs.
async function bakeGradients(variants) {
  const tiles = new Map()
  const targets = []
  for (let i = 0; i < variants[0].length; i++) {
    const group = variants.map((v) => v[i])
    const triples = group.map((t) =>
      group[0].vs.map((v) => t.vs.find((u) => u.key === v.key).color),
    )
    if (
      triples.every((cs) => cs.every((c) => c === cs[0])) ||
      triples.every((cs) => cs.every((c, j) => c === triples[0][j]))
    )
      continue
    if (group.some((t) => t.st.t)) throw Error('Layered vertex tint requires a separate bake')
    const signature = JSON.stringify(triples)
    if (!tiles.has(signature)) tiles.set(signature, { triples, index: tiles.size })
    targets.push({ group, index: tiles.get(signature).index })
  }
  if (!tiles.size) return
  const size = 16,
    columns = Math.ceil(Math.sqrt(tiles.size)),
    width = size * columns
  for (let j = 0; j < variants.length; j++) {
    const pixels = Buffer.alloc(width * width * 3)
    for (const { triples, index } of tiles.values()) {
      const [a, b, c] = triples[j].map((hex) => new Color('#' + hex))
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x - 2) / 11,
            v = (y - 2) / 11
          const color = a
            .clone()
            .multiplyScalar(1 - u - v)
            .add(b.clone().multiplyScalar(u))
            .add(c.clone().multiplyScalar(v))
          const offset =
            ((Math.floor(index / columns) * size + y) * width + (index % columns) * size + x) * 3
          pixels.writeUIntBE(color.getHex(), offset, 3)
        }
    }
    const image = await sharp(pixels, { raw: { width, height: width, channels: 3 } })
      .png()
      .toBuffer()
    const t = hash(image).slice(0, 20)
    textures.set(t, image)
    for (const { group, index } of targets) {
      const triangle = group[j]
      triangle.st = { ...triangle.st, t }
      triangle.vs = triangle.vs.map((vertex) => {
        const corner = group[0].vs.findIndex((v) => v.key === vertex.key)
        return {
          ...vertex,
          color: 'ffffff',
          uv: [
            ((index % columns) * size + (corner === 1 ? 13.5 : 2.5)) / width,
            (Math.floor(index / columns) * size + (corner === 2 ? 13.5 : 2.5)) / width,
          ],
        }
      })
    }
  }
}

// One slot per set of faces that always change together across the source finishes.
// Vertices are compared in placement space. Face order and glTF material indices may differ.
export async function mergeFamily(rows, materials) {
  const key = rows[0].key
  const variants = await Promise.all(rows.map((r) => faces(r, true)))
  await bakeGradients(variants)
  const slots = new Map()
  // Retain the invariant vertex paint of detailed miniatures without hundreds of draw calls.
  const intricate = new Set(variants[0].flatMap((t) => t.vs.map((v) => v.color))).size > 16
  const doc = new Document()
  const root = doc.createScene(),
    buf = doc.createBuffer(),
    mesh = doc.createMesh()
  root.addChild(doc.createNode().setMesh(mesh))
  for (let i = 0; i < variants[0].length; i++) {
    const group = variants.map((v) => v[i])
    const first = group[0]
    if (group.some((t) => t.key !== first.key)) throw Error('Misaligned triangle ' + key)
    const colors = group.map((t) => t.vs.map((v) => v.color))
    const shared = colors.every((cs) => cs.every((c, j) => c === colors[0][j]))
    const keep = shared && intricate
    if (!keep && colors.some((cs) => cs.some((c) => c !== cs[0])))
      throw Error('Cannot flatten varying vertex colors ' + key)
    const authoredUvs = group
      .filter((t) => t.st.t)
      .map((t) =>
        JSON.stringify(t.vs.map((v) => [v.key, v.uv?.map((x) => Math.round(x * 1000))]).sort()),
      )
    if (new Set(authoredUvs).size > 1) throw Error('Incompatible UVs ' + key)
    const looks = group.map(({ st }, j) => ({
      color: keep ? 'ffffff' : colors[j][0],
      a: st.a,
      r: st.r,
      m: st.m,
      t: st.t,
      unlit: st.unlit,
      emissive: st.emissive,
      strength: st.strength,
    }))
    const sig = JSON.stringify([looks, keep])
    if (!slots.has(sig))
      slots.set(sig, { looks, keep, positions: [], normals: [], uvs: [], rgb: [] })
    const slot = slots.get(sig)
    const textured = group.find((t) => t.st.t)
    for (const v of first.vs) {
      const uv = textured?.vs.find((x) => x.key === v.key)?.uv || v.uv
      const [x, y, z] = v.point,
        [a, b, c] = v.n.map(Math.abs)
      slot.positions.push(...v.point)
      slot.normals.push(...v.n)
      slot.uvs.push(...(uv ?? (b >= a && b >= c ? [x, z] : a >= c ? [z, y] : [x, y])))
      if (keep) slot.rgb.push(...new Color('#' + v.color).toArray())
    }
  }
  const refs = rows.map(() => ({}))
  const attr = (type, values) =>
    doc.createAccessor().setBuffer(buf).setType(type).setArray(new Float32Array(values))
  let n = 0
  for (const slot of slots.values()) {
    const { looks, positions, normals, uvs, rgb } = slot
    const base = looks[0]
    const role = (base.a < 1 ? '玻璃' : base.m > 0.45 ? '金属' : base.t ? '饰面' : '部件') + ++n
    const m = doc
      .createMaterial('slot_' + role)
      .setBaseColorFactor([...new Color('#' + base.color).toArray(), base.a])
      .setMetallicFactor(base.m)
      .setRoughnessFactor(base.r)
      .setDoubleSided(true)
    if (base.unlit)
      m.setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit())
    if (base.emissive) m.setEmissiveFactor(base.emissive)
    if (base.strength)
      m.setExtension(
        'KHR_materials_emissive_strength',
        doc
          .createExtension(KHRMaterialsEmissiveStrength)
          .createEmissiveStrength()
          .setEmissiveStrength(base.strength),
      )
    if (base.a < 1) m.setAlphaMode('BLEND')
    if (base.t)
      m.setBaseColorTexture(
        doc
          .createTexture()
          .setImage(textures.get(base.t))
          .setMimeType(textures.get(base.t)[0] === 137 ? 'image/png' : 'image/jpeg'),
      )
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', attr('VEC3', positions))
      .setAttribute('NORMAL', attr('VEC3', normals))
      .setAttribute('TEXCOORD_0', attr('VEC2', uvs))
    if (rgb.length) primitive.setAttribute('COLOR_0', attr('VEC3', rgb))
    mesh.addPrimitive(primitive.setMaterial(m))
    for (const [idx, look] of looks.entries()) {
      const id = hash(JSON.stringify(look)).slice(0, 16)
      if (look.t && !materials[id]) {
        // GLTFLoader uses flipY=false, while the scene texture loader uses flipY=true.
        await sharp(textures.get(look.t))
          .flip()
          .png()
          .toFile(dir + 'finishes/' + look.t + '.png')
      }
      materials[id] = look
      refs[idx][role] = id
    }
  }
  const bytes = await io.writeBinary(doc)
  writeFileSync(dir + 'shared/' + key + '.glb', bytes)
  return {
    key,
    refs,
    hash: hash(bytes),
    bytes: bytes.length,
    slots: n,
    triangles: variants[0].length,
  }
}
