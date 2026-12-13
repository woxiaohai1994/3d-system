import { CATALOG_ITEMS } from '@pascal-app/editor/catalog'
import { catalogDisplayName } from '@pascal-app/editor/catalog-label'
import { type ModelFacts, type ModelRecord, modelMetadataSchema, modelTransform } from './contracts'
import { oakPublic } from './oak-library'
import { residentialCategory } from './residential-categories'

import seasonal from './season.json'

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

builtinRecords.push(...oakPublic)

for (const row of seasonal) {
  const { key, hash, bytes } = row
  const metadata = modelMetadataSchema.parse(row.metadata)
  const id = `season-${key}`
  const facts: ModelFacts = {
    ...row.facts,
    min: row.facts.min as ModelFacts['min'],
    max: row.facts.max as ModelFacts['max'],
    dimensions: row.facts.dimensions as ModelFacts['dimensions'],
  }
  const asset: ModelRecord['asset'] = {
    id,
    name: metadata.name,
    category: metadata.category,
    tags: metadata.tags,
    source: 'library',
    src: `/backlot/season/${key}.glb`,
    thumbnail: `/backlot/season/${key}.webp`,
    ...modelTransform(facts, metadata),
    ...(metadata.mounting === 'floor' ? {} : { attachTo: metadata.mounting }),
    ...(row.surface
      ? { surface: { height: typeof row.surface === 'number' ? row.surface : facts.dimensions[1] } }
      : {}),
  }
  builtinRecords.push({
    id,
    hash,
    bytes,
    metadata,
    facts,
    asset,
    baseAsset: asset,
    filename: `${key}.glb`,
    revision: 0,
    status: 'published',
    origin: 'builtin',
    createdAt: '2026-12-13T00:00:00.000Z',
  })
}
