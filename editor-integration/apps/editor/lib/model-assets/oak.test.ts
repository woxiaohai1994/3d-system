import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { builtinRecords } from './builtins'
import { ModelAssetStore } from './store'
import { categoryCounts, initialTaxonomy, validateTaxonomy } from './taxonomy'

const oak = builtinRecords.filter((r) => r.id.startsWith('oak-'))

test('Oak models have local geometry, previews and usable bounds', () => {
  const counts = categoryCounts(initialTaxonomy.nodes, oak, 'published')
  expect(oak.filter((r) => !r.id.startsWith('oak-piece-'))).toHaveLength(171)
  expect(oak.length).toBeGreaterThan(1700)
  expect(counts.get('landscape')).toBeGreaterThan(100)
  expect(oak.some((r) => r.id === 'oak-H01')).toBe(false)
  expect(oak.every((r) => counts.has(r.metadata.category))).toBe(true)
  expect(new Set(oak.map((r) => r.id)).size).toBe(oak.length)
  for (const record of oak) {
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
