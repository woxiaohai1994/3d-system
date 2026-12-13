import { CATALOG_ITEMS } from '@pascal-app/editor/catalog'
import { catalogDisplayName } from '@pascal-app/editor/catalog-label'
import oakModels from '../../public/backlot/oak/catalog.json'
import categories from '../../public/backlot/oak/parts/categories.json'
import pieces from '../../public/backlot/oak/parts/pieces.json'
import { type ModelRecord, modelMetadataSchema, modelTransform } from './contracts'
import { residentialCategory } from './residential-categories'

export const builtinRecords: ModelRecord[] = CATALOG_ITEMS.map((asset) => {
  const category = residentialCategory(asset.id, asset.category)
  const dimensions = asset.dimensions ?? [1, 1, 1]
  return {
    id: asset.id,
    revision: 0,
    status: 'published',
    origin: 'builtin',
    filename: asset.name,
    hash: '',
    bytes: 0,
    createdAt: '1970-01-01T00:00:00.000Z',
    metadata: modelMetadataSchema.parse({
      name: catalogDisplayName('zh-CN', asset),
      englishName: asset.name,
      category,
      tags: asset.tags ?? [],
      mounting: asset.attachTo === 'wall' ? 'wall-side' : (asset.attachTo ?? 'floor'),
    }),
    facts: {
      min: [0, 0, 0],
      max: dimensions,
      dimensions,
      meshNames: [],
      materials: [],
      vertexCount: 0,
      triangleCount: 0,
      warnings: ['尺寸来自原始目录；尚未重新测量模型几何。'],
    },
    asset: { ...asset, category },
    baseAsset: asset,
  }
})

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

for (const {
  key,
  name,
  category: originalCategory,
  info,
  min,
  max,
  dimensions,
  bytes,
  hash,
  ...counts
} of [...oakModels, ...pieces]) {
  const piece = key.startsWith('piece-')
  const category = piece ? originalCategory : (categories as Record<string, string>)[key]
  if (!category) continue
  const path = `/backlot/oak/${piece ? 'parts/' : ''}${key}`
  const id = `oak-${key}`
  const tags = ['栎庭', key, ...(piece ? info.split(' ').slice(0, 28) : [info])]
  const mounting = ceiling.has(key) ? 'ceiling' : wall.has(key) ? 'wall-side' : 'floor'
  const metadata = modelMetadataSchema.parse({ name, category, tags, mounting, description: info })
  const facts: ModelRecord['facts'] = {
    ...counts,
    min: min as [number, number, number],
    max: max as [number, number, number],
    dimensions: dimensions as [number, number, number],
    meshNames: [],
    materials: [],
    warnings: [],
  }
  const asset: ModelRecord['asset'] = {
    id,
    name,
    category,
    tags,
    source: 'library',
    src: `${path}.glb`,
    thumbnail: `${path}.webp`,
    ...modelTransform(facts, metadata),
    ...(mounting === 'floor' ? {} : { attachTo: mounting }),
    ...(surfaces.has(key) || /^(长桌|蛋糕台|四人圆桌|阅读灯边桌)$/.test(name)
      ? { surface: { height: dimensions[1]! } }
      : {}),
  }
  builtinRecords.push({
    id,
    metadata,
    facts,
    asset,
    baseAsset: asset,
    bytes,
    hash,
    filename: `${key}.glb`,
    revision: 0,
    status: 'published',
    origin: 'builtin',
    createdAt: '1970-01-01T00:00:00.000Z',
  })
}
