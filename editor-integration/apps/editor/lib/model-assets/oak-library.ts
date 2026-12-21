import oakModels from '../../public/backlot/oak/catalog.json'
import pieces from '../../public/backlot/oak/parts/pieces.json'
import { type ModelRecord, modelMetadataSchema, modelTransform } from './contracts'
import finishes from './oak-finishes.json'
import labels from './oak-labels.json'
import lampModels from './oak-lighting.json'
import { standalone } from './oak-selection'

export const looks: Record<string, { key: string; slots: Record<string, string> }> = finishes.looks
const models: Record<string, { hash: string; bytes: number; triangles: number }> = finishes.models
export const oakLighting = new Map(Object.entries(lampModels))
export const oakSources = new Map<string, ModelRecord>()
export const oakPublic: ModelRecord[] = []
export const oakPrivate = new Map<string, ModelRecord>()
const selected = new Set<string>()
const ceiling = new Set(['A06', 'poly-modern_ceiling_lamp_01'])
const wall = new Set(['A07', 'V02', 'V03', 'V06', 'V30', 'V31', 'X02', 'HW2', 'LV2', 'SP2', 'XC2'])
const surfaces = new Set([
  'F01',
  'F04',
  'F05',
  'F15',
  'F17',
  'V19',
  'V29',
  'poly-modern_coffee_table_01',
  'board',
  'mat',
  'books',
])

const oakLabels = new Map<
  string,
  { category: string; name: string; englishName: string; aliases?: string[] }
>()
for (const [category, rows] of Object.entries(labels)) {
  for (const row of rows) {
    const { name, englishName, keys } = row
    const aliases = 'aliases' in row ? row.aliases : undefined
    for (const key of keys) {
      if (oakLabels.has(key)) throw Error(`重复的模型编号 ${key}`)
      oakLabels.set(key, { category, name, englishName, aliases })
    }
  }
}

for (const {
  key,
  name: originalName,
  category: _originalCategory,
  info,
  min,
  max,
  dimensions,
  bytes,
  hash,
  ...counts
} of [...oakModels, ...pieces]) {
  const piece = key.startsWith('piece-')
  const label = oakLabels.get(key)
  if (!label) {
    if (piece) throw Error(`模型缺少分类 ${key}`)
    continue
  }
  const { category, name, englishName } = label
  const shared = models[key]
  const kit = oakLighting.get(key)
  const path = `/backlot/oak/${piece ? 'parts/' : ''}${key}`
  const id = `oak-${key}`
  const originalNames = [originalName, ...(label.aliases ?? [])]
  const tags = ['栎庭', key, ...originalNames, ...(piece ? info.split(' ') : [info])]
  const mounting =
    ceiling.has(key) || category === 'oak-ceilings'
      ? 'ceiling'
      : wall.has(key) ||
          category === 'oak-sconces' ||
          /窗帘$|挂画$|双联画$|留言板$|浴室药柜|浴室毛巾架|浴室暖风机|卷纸架|浴袍挂钩/.test(name)
        ? 'wall-side'
        : 'floor'
  const metadata = modelMetadataSchema.parse({
    name,
    englishName,
    category,
    tags: ['栎庭'],
    mounting,
  })
  const facts: ModelRecord['facts'] = {
    ...counts,
    ...(shared ? { vertexCount: shared.triangles * 3, triangleCount: shared.triangles } : {}),
    min: shared ? [-dimensions[0]! / 2, 0, -dimensions[2]! / 2] : (min as [number, number, number]),
    max: shared
      ? [dimensions[0]! / 2, dimensions[1]!, dimensions[2]! / 2]
      : (max as [number, number, number]),
    dimensions: dimensions as [number, number, number],
    meshNames: [],
    materials: [],
    warnings: [],
  }
  if (kit) {
    const [x, y, z] = kit.dimensions as [number, number, number]
    facts.min = [-x / 2, 0, -z / 2]
    facts.max = [x / 2, y, z / 2]
    facts.dimensions = [x, y, z]
    facts.triangleCount = kit.triangleCount
    facts.vertexCount = kit.vertexCount
  }
  const asset: ModelRecord['asset'] = {
    id,
    name,
    category,
    tags,
    source: 'library',
    src: kit
      ? `/backlot/native/${kit.hash}.glb`
      : shared
        ? `/backlot/oak/shared/${key}.glb`
        : `${path}.glb`,
    ...(kit && { lightZones: kit.zones }),
    thumbnail: `${path}.webp`,
    ...modelTransform(facts, metadata),
    ...(mounting === 'floor' ? {} : { attachTo: mounting }),
    ...(surfaces.has(key) || /^(长桌|蛋糕台|四人圆桌|阅读灯边桌)$/.test(originalName)
      ? { surface: { height: dimensions[1]! } }
      : {}),
  }
  oakSources.set(key, {
    id,
    metadata,
    originalNames,
    facts,
    asset,
    baseAsset: asset,
    bytes: kit?.bytes ?? shared?.bytes ?? bytes,
    hash: kit?.hash ?? shared?.hash ?? hash,
    filename: `${key}.glb`,
    revision: 0,
    status: 'published',
    origin: 'builtin',
    createdAt: '1970-01-01T00:00:00.000Z',
  })
}

for (const [key, record] of oakSources) {
  if ((looks[key]?.key ?? key) !== key) continue
  const { category, name } = record.metadata
  if (!standalone(category, name) || selected.has(name)) {
    oakPrivate.set(record.id, record)
    continue
  }
  selected.add(name)
  oakPublic.push(record)
}
