import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  catalogDisplayName,
  catalogMatchesSearch,
  setCatalogLabels,
} from '@pascal-app/editor/catalog-label'
import { builtinRecords } from './builtins'
import { looks, oakPrivate, oakSources } from './oak-library'
import { ModelAssetStore } from './store'
import {
  categoryCounts,
  categoryPath,
  categoryPathLabel,
  classifyRecord,
  initialTaxonomy,
  validateTaxonomy,
} from './taxonomy'

const oak = builtinRecords.filter((r) => r.id.startsWith('oak-'))

test('Oak models have local geometry, previews and usable bounds', () => {
  const counts = categoryCounts(initialTaxonomy.nodes, oak, 'published')
  expect(oakSources.size).toBe(1929)
  expect(Object.keys(looks)).toHaveLength(515)
  expect(new Set(Object.values(looks).map((l) => l.key)).size).toBe(142)
  expect(oak.length + oakPrivate.size).toBe(1556)
  expect(new Set(oak.map((r) => r.metadata.name)).size).toBe(oak.length)
  expect(counts.get('landscape')).toBeGreaterThan(0)
  expect(
    oak.some((r) =>
      ['oak-windows', 'oak-walls', 'oak-inside', 'oak-outside', 'oak-garage'].includes(
        r.metadata.category,
      ),
    ),
  ).toBe(false)
  expect(oak.some((r) => r.id === 'oak-H01')).toBe(false)
  expect(oak.every((r) => counts.has(r.metadata.category))).toBe(true)
  expect(new Set(oak.map((r) => r.id)).size).toBe(oak.length)
  for (const record of oakSources.values()) {
    const { asset } = record
    const read = (url: string) => readFileSync(join(import.meta.dir, '../../public', url))
    const glb = read(asset.src)
    expect(createHash('sha256').update(glb).digest('hex')).toBe(record.hash)
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
    // Item clones in the editor can lose instanced transforms, especially on tiny fixtures.
    expect(json.extensionsUsed ?? []).not.toContain('EXT_mesh_gpu_instancing')
    expect(json.cameras ?? []).toHaveLength(0)
    expect(read(asset.thumbnail).toString('ascii', 8, 12)).toBe('WEBP')
    expect(asset.dimensions?.every((n) => n >= 0.001 && n <= 100)).toBe(true)
  }
})

test('An existing library keeps its own categories and customizations across reopen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oak-models-'))
  try {
    const saved = {
      revision: 11,
      nodes: initialTaxonomy.nodes.filter((n) => !n.id.startsWith('oak-')),
    }
    saved.nodes.push({
      id: 'custom',
      name: '门窗构件',
      parentId: 'architecture',
      icon: 'architecture',
    })
    const path = join(dir, 'taxonomy.json')
    writeFileSync(path, JSON.stringify(saved))
    const store = new ModelAssetStore(dir, builtinRecords)
    const { nodes, revision } = store.taxonomy()
    validateTaxonomy(nodes)
    expect(revision).toBe(11)
    expect(nodes.filter((n) => !n.id.startsWith('oak-'))).toEqual(saved.nodes)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(saved)
    store.saveTaxonomy(
      revision,
      nodes.map((n) => (n.id === 'custom' ? { ...n, name: '门窗选集' } : n)),
    )
    const reopened = new ModelAssetStore(dir, builtinRecords).taxonomy()
    expect(reopened.nodes).toHaveLength(nodes.length)
    expect(reopened.nodes.find((n) => n.id === 'custom')?.name).toBe('门窗选集')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('all library items have a Chinese title, a searchable English name and a subcategory', () => {
  const { nodes } = initialTaxonomy
  expect(oak).toHaveLength(227)
  setCatalogLabels(builtinRecords)
  try {
    for (const record of builtinRecords) {
      const { asset, metadata } = classifyRecord(record, nodes)
      expect(categoryPath(nodes, asset.category).length).toBeGreaterThan(1)
      expect(asset.name).toMatch(/^[\p{Script=Han}]+$/u)
      expect(metadata.englishName).toMatch(/[a-z]/i)
      expect(catalogDisplayName('zh-CN', asset)).toBe(metadata.name)
      expect(catalogDisplayName('en', asset)).toBe(metadata.englishName)
      expect(catalogMatchesSearch(asset, metadata.englishName)).toBe(true)
      expect(catalogDisplayName('zh-CN', asset, 'My custom title')).toBe('My custom title')
      for (const name of record.originalNames ?? []) {
        expect(catalogDisplayName('zh-CN', asset, name)).toBe(metadata.name)
      }
    }
    const bathroomDoors = [...oakPrivate.values()].filter((r) => r.metadata.name === '浴室门')
    expect(bathroomDoors.length).toBeGreaterThan(0)
    for (const record of bathroomDoors) {
      expect(categoryPathLabel(nodes, record.metadata.category)).toBe(
        '房屋建筑 / 门窗构件 / 室内门',
      )
    }
    expect(oak.find((r) => r.metadata.name === '升降办公桌')?.metadata.category).toBe('office')
    expect(oak.find((r) => r.metadata.name === '橡木砧板')?.metadata.category).toBe('oak-utensils')
  } finally {
    setCatalogLabels([])
  }
})

test('nested cabinet IDs survive folder renames and later explicit model edits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'))
  try {
    const nodes = initialTaxonomy.nodes.filter((n) => !n.id.startsWith('oak-'))
    nodes.push(
      { id: 'user-cabinets', name: '橱柜', parentId: 'kitchen', icon: 'kitchen' },
      { id: 'user-floor', name: '落地橱柜', parentId: 'user-cabinets', icon: 'kitchen' },
    )
    writeFileSync(join(dir, 'taxonomy.json'), JSON.stringify({ revision: 4, nodes }))
    const store = new ModelAssetStore(dir, builtinRecords)
    const tree = store.taxonomy()
    expect(store.get('cabinet').metadata.category).toBe('user-floor')
    expect(tree.nodes.find((n) => n.name === '吊柜')?.parentId).toBe('user-cabinets')
    store.saveTaxonomy(
      4,
      tree.nodes.map((n) => (n.id === 'user-floor' ? { ...n, name: '厨房地柜' } : n)),
    )
    const reopened = new ModelAssetStore(dir, builtinRecords)
    const cabinet = reopened.get('cabinet')
    expect(categoryPathLabel(reopened.taxonomy().nodes, cabinet.metadata.category)).toBe(
      '厨房餐饮 / 橱柜 / 厨房地柜',
    )
    const original = reopened.get('tv-stand')
    reopened.publish(
      original.id,
      0,
      { ...original.metadata, category: 'furniture' },
      Buffer.from('89504e470d0a1a0a', 'hex'),
    )
    expect(reopened.get(original.id).metadata.category).toBe('furniture')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('retired cards stay out of search, while earlier custom edits and light collections remain available', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oak-archive-'))
  try {
    const store = new ModelAssetStore(dir, builtinRecords)
    const record = [...oakPrivate.values()].find((r) => r.metadata.name === '浴室门')!
    expect(store.list().some((r) => r.id === record.id)).toBe(false)
    const saved = store.setCollection(record.id, 0, 'lights', true)
    expect(store.list().find((r) => r.id === record.id)?.collections).toEqual(['lights'])
    const cleared = store.setCollection(saved.id, saved.revision, 'lights', false)
    expect(store.list().some((r) => r.id === record.id)).toBe(false)
    store.publish(
      cleared.id,
      cleared.revision,
      { ...cleared.metadata, name: '自用推拉门' },
      Buffer.from('89504e470d0a1a0a', 'hex'),
    )
    expect(
      new ModelAssetStore(dir, builtinRecords).list().find((r) => r.id === record.id)?.metadata
        .name,
    ).toBe('自用推拉门')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('native decor replaces the catalogue source without mutating old collection records or GLBs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oak-lit-'))
  try {
    const store = new ModelAssetStore(dir, builtinRecords)
    const parts = join(import.meta.dir, '../../public/backlot/oak/parts')
    const originals = JSON.parse(readFileSync(join(parts, 'pieces.json'), 'utf8'))
    const read = (src: string) => readFileSync(join(import.meta.dir, '../../public', src))
    const upgraded = oak.filter((r) => r.asset.lightZones)
    expect(upgraded).toHaveLength(3)
    for (const record of upgraded) {
      const key = record.id.slice(4)
      const original = originals.find((p: { key: string }) => p.key === key)
      const src = `/backlot/oak/parts/${key}.glb`
      expect(createHash('sha256').update(read(src)).digest('hex')).toBe(original.hash)
      expect(record.asset.src).toBe(`/backlot/native/${record.hash}.glb`)
      const glb = read(record.asset.src)
      const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
      expect(json.extensionsUsed ?? []).not.toContain('KHR_materials_unlit')
      expect(json.materials.every((m: { alphaMode?: string }) => m.alphaMode !== 'BLEND')).toBe(
        true,
      )
      expect(
        JSON.parse(
          json.nodes.find((n: { extras?: { oakLightZones?: string } }) => n.extras?.oakLightZones)
            .extras.oakLightZones,
        ),
      ).toEqual(record.asset.lightZones)
      const saved = store.publish(
        record.id,
        0,
        { ...record.metadata, name: '原有自定义', unitScale: 1.25 },
        Buffer.from('89504e470d0a1a0a', 'hex'),
      )
      const path = join(dir, `builtin-${record.id}`, 'record.json')
      const old = {
        ...saved,
        hash: original.hash,
        asset: { ...saved.asset, src, lightZones: undefined },
        baseAsset: { ...saved.baseAsset, src, lightZones: undefined },
      }
      const text = JSON.stringify(old)
      writeFileSync(path, text)
      const current = store.get(record.id)
      expect(current.asset.src).toBe(record.asset.src)
      expect(current.asset.lightZones).toEqual(record.asset.lightZones)
      expect(current.asset.scale).toEqual([1.25, 1.25, 1.25])
      expect(current.metadata.name).toBe('原有自定义')
      expect(readFileSync(path, 'utf8')).toBe(text)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
