import { CylinderGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import type { BulbHead } from '../appearance'
import type { Part } from '../bulb-shape'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { LightSettings } from '../schema'
import { c9, stake } from './c9'
import { patio } from './patio'
import { small } from './small'

export type Detail = 0 | 1 | 2
// Split the source section IDs once. A scene owns its GPU instance attributes.
function section(g: BufferGeometry, tags: number[], angle: number, flat = false) {
  const role = g.getAttribute('role') || g.getAttribute('section')
  const position = g.getAttribute('position'),
    normal = g.getAttribute('normal')
  const vertices: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  const map = new Map<number, number>()
  for (let i = 0; i < g.index!.count; i++) {
    const j = g.index!.getX(i)
    if (!tags.includes(role.getX(j))) continue
    let k = map.get(j)
    if (k === undefined) {
      k = map.size
      map.set(j, k)
      vertices.push(position.getX(j), position.getY(j), position.getZ(j))
      normals.push(normal.getX(j), normal.getY(j), normal.getZ(j))
    }
    indices.push(k)
  }
  const part = new BufferGeometry()
  part.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  part.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  part.setIndex(indices)
  part.rotateX(angle)
  if (!flat) return part
  const facets = part.toNonIndexed()
  part.dispose()
  facets.computeVertexNormals()
  return facets
}
const library = new Map<string, BufferGeometry[]>()
function prototypes(head: BulbHead, tier: Detail, facet: boolean) {
  const key = head + tier + String(facet)
  const cached = library.get(key)
  if (cached) return cached
  let shapes: BufferGeometry[]
  if (head === 'c9') shapes = c9(tier, facet)
  else if (head === 's14') {
    const solid = patio(Math.max(1, tier) as Detail, false),
      up = Math.PI / 2
    shapes = [
      section(solid, [3], up),
      // Keep the conductor and emitter slots even when the outer socket
      // is too small on screen to resolve its threads and clip.
      section(tier === 0 ? patio(0, false) : solid, [1, 2, 8], up),
      section(solid, [4, 6], up),
      section(patio(tier, true), [5, 7], up),
    ]
  } else {
    const g = small(head === 'mini' ? 1 : 0, tier)
    const socket = section(g, [0], -Math.PI / 2)
    const tails = [-1, 1].map((i) => {
      const tail = new CylinderGeometry(0.0005, 0.0005, 0.005, 8).translate(i * 0.00051, 0.00225, 0)
      tail.deleteAttribute('uv')
      return tail
    })
    shapes = [
      section(g, [1, 2], -Math.PI / 2, head === 'c6' && tier === 2),
      mergeGeometries([socket, ...tails]),
    ]
  }
  library.set(key, shapes)
  return shapes
}
export function productParts(n: LightSettings, tier: Detail = 2): Part[] {
  const head = n.bulbHead
  const finish = n.lens ?? 'facet'
  const transparent = n.jacket === 'clear'
  const shell = head === 's14' || finish === 'clear'
  const parts: Part[] = []
  function add(
    g: BufferGeometry,
    name: string,
    color: string,
    roughness: number,
    metalness = 0,
    opacity = 1,
    emission = false,
  ) {
    if (!g.getAttribute('position').count) return
    const geometry = g.clone()
    geometry.name = name
    const material = new MeshStandardNodeMaterial({
      color,
      roughness,
      metalness,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1,
      side: DoubleSide,
    })
    material.name = name
    parts.push({ geometry, material, emission })
  }
  const [source, base, leads, cover] = prototypes(head, tier, head === 'c9' && finish === 'facet')
  add(
    source!,
    head === 'c9' || head === 's14' ? 'filament' : head === 'c6' ? 'prism' : 'LED',
    head === 'c6' ? '#90643a' : '#f6e7cb',
    0.19,
    head === 'c6' ? 0.32 : 0,
    1,
    true,
  )
  if (base) add(base, 'socket', n.cableColor, 0.36, 0.045, transparent ? 0.68 : 1)
  if (leads) add(leads, 'conductors', '#bfa56d', 0.27, 0.78)
  if (cover)
    add(
      cover,
      shell ? 'glass' : finish,
      shell ? '#6c7783' : finish === 'frost' ? '#b7b8bc' : '#528476',
      finish === 'frost' && !shell ? 0.52 : 0.12,
      finish === 'facet' && !shell ? 0.42 : 0.06,
      shell ? 0.18 : finish === 'frost' ? 1 : 0.88,
      true,
    )
  if (n.fixture === 'stake') {
    if (!library.has('stake')) library.set('stake', [stake()])
    add(library.get('stake')![0]!, 'ground-pin', '#22252a', 0.44)
  }
  return parts
}
