import type { CachedCatalog, ModelCatalogCache } from '@/lib/ai-preferences-schema'

export type { CachedCatalog, ModelCatalogCache } from '@/lib/ai-preferences-schema'
export { cachedCatalogSchema } from '@/lib/ai-preferences-schema'

let catalogs: ModelCatalogCache = {}
export function readModelCache(): ModelCatalogCache {
  return catalogs
}
export function replaceModelCache(next: ModelCatalogCache) {
  catalogs = next
}
export function writeModelCache(presetId: string, catalog: CachedCatalog) {
  catalogs = { ...catalogs, [presetId]: catalog }
}
