import { bulbLook } from './quick-layout'
import { asBulbAsset, type LightAssetInput } from './assets'
import type { LightSettings } from './schema'
import { cableSpec, type BulbHead } from './appearance'

export type ModelChoice =
  | { kind: 'builtin'; head: BulbHead }
  | { kind: 'asset'; asset: LightAssetInput }
  | { kind: 'current' }

export function appearancePatch(value: LightSettings, choice: ModelChoice): Partial<LightSettings> {
  if (choice.kind === 'current') return {}
  if (choice.kind === 'asset') {
    if (value.asset?.id === choice.asset.id) return {}
    return { asset: asBulbAsset(choice.asset), modelScale: 1 }
  }
  if (!value.asset && value.bulbHead === choice.head) return {}
  return {
    ...bulbLook(choice.head, value.fixture === 'stake'),
    ...cableSpec(choice.head, value.bulbHead === 's14' ? 'green' : value.jacket),
  }
}
