import { type AnyNode, type AnyNodeId } from '@pascal-app/core'
import { BuildingNode, ItemNode, LevelNode, SiteNode } from '@pascal-app/core/schema'
import { PLUGIN_ID, type Vec3 } from '@xiaohai/pascal-string-lights/schema'
import { type Row, washSettings } from '@xiaohai/pascal-string-lights/wash-settings'
import standardCatalog from '../../public/backlot/courtyard/catalog.json'
import ridgeCatalog from '../../public/backlot/ridge/catalog.json'

const catalog = { ...standardCatalog, ...ridgeCatalog }

export type Piece = keyof typeof catalog
export const names: Record<Piece, string> = {
  drive: '车道与平台',
  border: '前院花境',
  core: '首层与凸窗',
  upper: '错层墙体',
  roofs: '高低主屋面',
  garage: '前凸车库',
  'garage-roof': '车库山墙',
  'garage-doors': '单门与双门',
  annex: '侧车库',
  portico: '高拱门廊',
  lot: '步道与地基',
  sage: '鼠尾草绿挂板',
  brick: '红砖墙',
  short: '单层坡顶',
  stone: '石拱入口',
  tall: '通高柱廊',
  gallery: '双层阳台',
  'upper-full': '等宽二层',
  'upper-half': '收窄二层',
  'upper-window': '二楼中窗',
  'upper-door': '阳台门',
  'roof-full': '大屋顶',
  'roof-half': '窄屋顶',
  'roof-wing': '两翼屋顶',
  blind: '外景门窗',
  'plan-open': '开放客餐厅',
  'plan-split': '分区客餐厅',
  'hearth-ivory': '白色壁炉',
  'hearth-stone': '石砌壁炉',
  'garden-pine': '松柏前院',
  'garden-flower': '花境前院',
  'back-lounge': '围炉休闲',
  'back-dining': '户外聚餐',
  deck: '露天甲板',
  arbor: '木廊架',
  veranda: '带顶后廊',
  'pergola-free': '独立花架',
  'gazebo-free': '八角凉亭',
}
export type Home = {
  fixed?: {
    ground: Piece[]
    top: Piece[]
    views: Record<string, [Vec3, Vec3, number]>
    wash: Row[]
  }
  shell?: 'sage' | 'brick'
  upper?: 'upper-full' | 'upper-half' | null
  porch?: 'short' | 'tall' | 'gallery' | 'stone' | null
  plan: 'plan-open' | 'plan-split' | null
  hearth: 'hearth-stone' | 'hearth-ivory' | null
  garden?: 'garden-pine' | 'garden-flower'
  back: 'back-lounge' | 'back-dining'
  attached: 'deck' | 'arbor' | 'veranda'
  free: 'pergola-free' | 'gazebo-free' | null
}
export const recipes: Home[] = [
  {
    shell: 'sage',
    upper: null,
    porch: 'short',
    plan: 'plan-open',
    hearth: 'hearth-ivory',
    garden: 'garden-flower',
    back: 'back-lounge',
    attached: 'deck',
    free: 'pergola-free',
  },
  {
    shell: 'brick',
    upper: 'upper-full',
    porch: 'gallery',
    plan: 'plan-split',
    hearth: 'hearth-stone',
    garden: 'garden-pine',
    back: 'back-dining',
    attached: 'arbor',
    free: 'gazebo-free',
  },
  {
    shell: 'sage',
    upper: 'upper-half',
    porch: 'tall',
    plan: null,
    hearth: null,
    garden: 'garden-flower',
    back: 'back-dining',
    attached: 'veranda',
    free: 'gazebo-free',
  },
  {
    shell: 'brick',
    upper: null,
    porch: 'stone',
    plan: 'plan-open',
    hearth: 'hearth-stone',
    garden: 'garden-pine',
    back: 'back-lounge',
    attached: 'veranda',
    free: 'pergola-free',
  },
]
export function homeOf(b: BuildingNode) {
  return b.metadata.courtyardHome as Home | undefined
}
export function resolveHome(home: Home): Home {
  if (!home.upper && (home.porch === 'tall' || home.porch === 'gallery'))
    return { ...home, porch: 'short' }
  return home
}
const rise = 3.15
type Nodes = Record<AnyNodeId, AnyNode>
type Part = { key: Piece; level: 0 | 1; rise: number }
export function parts(h: Home) {
  const result: Record<string, Part> = {}
  const add = (slot: string, key: Piece | null | undefined, level: 0 | 1 = 0, y = 0) => {
    if (key) result[slot] = { key, level, rise: y }
  }
  if (h.fixed) {
    for (const key of h.fixed.ground) add(key, key)
    // Preassembled parts share a single origin at the threshold. The editor adds the storey height.
    for (const key of h.fixed.top) add(key, key, 1, -rise)
  } else {
    add('lot', 'lot')
    add('shell', h.shell)
    add('porch', h.porch)
    add('upper', h.upper, 1)
    if (h.upper) add('opening', h.porch === 'gallery' ? 'upper-door' : 'upper-window', 1)
    const narrow = h.upper === 'upper-half'
    add('roof', narrow ? 'roof-half' : 'roof-full', 1, h.upper ? rise : 0)
    if (narrow) add('wings', 'roof-wing', 1)
  }
  add('plan', h.plan ?? 'blind')
  if (h.plan) add('hearth', h.hearth)
  add('garden', h.garden)
  add('back', h.back)
  add('attached', h.attached)
  add('free', h.free)
  return result
}
function washRows(h: Home) {
  if (h.fixed) return h.fixed.wash
  const rows: Row[] = []
  function eaves(left: number, right: number, y: number, side: number) {
    for (const sign of [-1, 1]) {
      const z = 4.09 * sign
      rows.push({
        a: [left, y, z],
        b: [right, y, z],
        normal: [0, 0, sign],
        count: 1 + Math.round((right - left) / 0.52),
        offset: 0.17,
      })
      if (!side || side === sign) {
        const x = sign === -1 ? left - 0.23 : right + 0.23
        rows.push({
          a: [x, y, -3.86],
          b: [x, y, 3.86],
          normal: [sign, 0, 0],
          count: 16,
          offset: 0.17,
        })
      }
    }
  }
  const narrow = h.upper === 'upper-half',
    w = narrow ? 3.46 : 5.26
  eaves(-w, w, h.upper ? 6.45 : 3.3, 0)
  if (narrow) {
    eaves(-5.26, -3.77, 3.3, -1)
    eaves(3.77, 5.26, 3.3, 1)
  }
  return rows
}
const add = (a: number[], b: number[]): Vec3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!]
function install(home: string, slot: string, { key, rise: y }: Part, parentId: LevelNode['id']) {
  const kit = catalog[key]
  const metadata = { kitSlot: slot, kitKey: key, kitRise: y }
  const position = add(kit.center, [0, 0.32 + y, 4])
  const library = Object.hasOwn(ridgeCatalog, key) ? 'ridge' : 'courtyard'
  const asset = `/backlot/${library}/${key}`
  const label = `${home} · ${names[key]}`
  const host = ItemNode.parse({
    name: label,
    position,
    parentId,
    metadata,
    asset: {
      id: `${library}-${key}`,
      name: names[key],
      category: 'architecture',
      src: `${asset}.glb`,
      thumbnail: `${asset}.jpg`,
      dimensions: kit.size,
    },
  })
  return [host]
}

export function levelsOf(nodes: Nodes, b: BuildingNode) {
  return b.children
    .map((id) => nodes[id as AnyNodeId])
    .filter((n): n is LevelNode => n?.type === 'level')
    .sort((a, b) => a.level - b.level)
}
export function homeChanges(nodes: Nodes, b: BuildingNode, choice: Home) {
  const home = resolveHome(choice),
    wanted = parts(home),
    levels = levelsOf(nodes, b)
  if (levels[0]?.level !== 0 || levels[1]?.level !== 1)
    throw Error('缺少原有楼层，请撤销楼层更改。')
  const existing = new Map<string, AnyNode[]>()
  for (const level of levels)
    for (const id of level.children) {
      const n = nodes[id as AnyNodeId]
      const slot = n?.metadata.kitSlot
      if (!n || typeof slot !== 'string') continue
      if (!existing.has(slot)) existing.set(slot, [])
      existing.get(slot)!.push(n)
    }
  const remove: AnyNodeId[] = [],
    create: { node: AnyNode; parentId: AnyNodeId }[] = []
  for (const slot of new Set([...existing.keys(), ...Object.keys(wanted)])) {
    const prior = existing.get(slot) ?? [],
      part = wanted[slot]
    if (
      part &&
      prior.some(
        (n) =>
          n.type === 'item' && n.metadata.kitKey === part.key && n.metadata.kitRise === part.rise,
      )
    )
      continue
    remove.push(...prior.map((n) => n.id))
    if (!part) continue
    const parentId = levels[part.level]!.id
    for (const node of install(b.name ?? '', slot, part, parentId)) create.push({ node, parentId })
  }
  const old = washSettings.safeParse(b.metadata.wallWash)
  const wallWash = washSettings.parse({
    ...(old.success ? old.data : { enabled: false }),
    rows: washRows(home),
  })
  const metadata = { ...b.metadata, courtyardHome: home, wallWash }
  return { create, delete: remove, update: [{ id: b.id, data: { metadata } }] }
}
export function courtyardScene(
  houses = [
    { name: 'C · 松径', x: -9.3, home: recipes[0]! },
    { name: 'D · 红枫', x: 9.3, home: recipes[1]! },
  ],
) {
  const site = SiteNode.parse({
    name: '住宅组合',
    metadata: { courtyard: true },
    polygon: {
      type: 'polygon',
      points: [
        [-20, -17],
        [20, -17],
        [20, houses.length === 1 ? 20 : 17],
        [-20, houses.length === 1 ? 20 : 17],
      ],
    },
  })
  const nodes: Nodes = { [site.id]: site }
  for (const { name, x, home } of houses) {
    const b = BuildingNode.parse({ name, parentId: site.id, position: [x, 0, 0] })
    site.children.push(b.id)
    nodes[b.id] = b
    for (const level of [0, 1]) {
      const l = LevelNode.parse({
        name: name + (level ? ' · 上层与屋盖' : ' · 首层'),
        level,
        height: rise,
        parentId: b.id,
      })
      b.children.push(l.id)
      nodes[l.id] = l
    }
    const changes = homeChanges(nodes, b, home)
    b.metadata = changes.update[0]!.data.metadata
    for (const { node, parentId } of changes.create) {
      nodes[node.id] = node
      const level = nodes[parentId] as LevelNode
      ;(level.children as string[]).push(node.id)
    }
  }
  return {
    nodes,
    rootNodeIds: [site.id],
    installedPlugins: [PLUGIN_ID],
    materials: {},
    collections: {},
  }
}
