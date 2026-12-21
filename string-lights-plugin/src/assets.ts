import type { AssetInput } from '@pascal-app/core'
import type { Object3D } from 'three'
import { create } from 'zustand'
import { BulbAsset } from './schema'

export type LightAssetInput = AssetInput & { availableMaterials?: string[]; stringLight?: boolean }
type CollectionHandler = (id: string, enabled: boolean) => Promise<void>
export const useLightAssets = create<{
  assets: LightAssetInput[]
  mounted: Record<string, { src: string; root: Object3D }>
  errors: Record<string, boolean>
  attempts: Record<string, number>
  materials: Record<string, string[]>
  updateCollection: CollectionHandler | null
}>(() => ({
  assets: [],
  mounted: {},
  attempts: {},
  errors: {},
  materials: {},
  updateCollection: null,
}))
// Only a GLB mounted by the native viewer can authorize a replacement.
export function registerLampModel(id: string, src: string, root: Object3D) {
  const entry = { src, root }
  useLightAssets.setState((s) => ({ mounted: { ...s.mounted, [id]: entry } }))
  return () => {
    useLightAssets.setState((s) => {
      if (s.mounted[id] !== entry) return s
      const mounted = { ...s.mounted }
      delete mounted[id]
      return { mounted }
    })
  }
}
export function setLightAssetCollectionHandler(updateCollection: CollectionHandler | null) {
  useLightAssets.setState({ updateCollection })
}
export function retryLampModel(src: string) {
  useLightAssets.setState((s) => ({
    errors: { ...s.errors, [src]: false },
    attempts: { ...s.attempts, [src]: (s.attempts[src] ?? 0) + 1 },
  }))
}
export function setAssetError(src: string, failed: boolean) {
  useLightAssets.setState((s) => ({ errors: { ...s.errors, [src]: failed } }))
}
export function setLightAssets(assets: LightAssetInput[]) {
  useLightAssets.setState({ assets })
}
export function asBulbAsset(asset: LightAssetInput) {
  return BulbAsset.parse({
    ...asset,
    id: asset.id ?? asset.src,
    connection: [0, 0, 0],
    emissionMaterials: [],
  })
}

export function setAssetMaterials(src: string, names: string[]) {
  const unique = [...new Set(names.filter(Boolean))]
  if (JSON.stringify(useLightAssets.getState().materials[src]) !== JSON.stringify(unique))
    useLightAssets.setState((s) => ({ materials: { ...s.materials, [src]: unique } }))
}
