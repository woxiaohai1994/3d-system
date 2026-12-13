import type { AssetInput } from '@pascal-app/core'
import { catalogZhCN } from '../../../i18n/catalog-messages'
import type { Locale } from '../../../i18n/messages'
import { CATALOG_ITEMS } from './catalog-items'

const builtins = new Map(CATALOG_ITEMS.map((item) => [item.id, item]))

type CatalogLabel = {
  asset: AssetInput
  metadata: { name: string; englishName: string }
  originalNames?: string[]
}
const library = new Map<string, CatalogLabel>()

export function setCatalogLabels(records: CatalogLabel[]) {
  library.clear()
  for (const record of records) if (record.asset.id) library.set(record.asset.id, record)
}

export function catalogDisplayName(locale: Locale, item: AssetInput, nodeName?: string): string {
  const record = item.id ? library.get(item.id) : undefined
  const name = nodeName || item.name
  if (record && record.asset.src === item.src) {
    const { metadata, originalNames } = record
    if (name === metadata.name || name === metadata.englishName || originalNames?.includes(name)) {
      return locale === 'en' && metadata.englishName ? metadata.englishName : metadata.name
    }
  }
  if (nodeName && nodeName !== item.name) return nodeName
  const builtin = item.id ? builtins.get(item.id) : undefined
  // Names from uploaded catalogs and renamed assets remain user content.
  if (locale !== 'zh-CN' || !builtin || item.src !== builtin.src || item.name !== builtin.name) {
    return item.name
  }
  return catalogZhCN[builtin.id!] ?? item.name
}

export function catalogMatchesSearch(item: AssetInput, query: string): boolean {
  const normalized = query.trim().toLocaleLowerCase()
  return [item.name, catalogDisplayName('zh-CN', item), ...(item.tags ?? [])].some((name) =>
    name.toLocaleLowerCase().includes(normalized),
  )
}
