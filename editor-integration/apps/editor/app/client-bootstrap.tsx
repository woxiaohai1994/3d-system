'use client'

// Loads `@pascal-app/nodes`' built-in plugin into the node registry on the
// client. Mounted from `layout.tsx` so every page in the standalone
// editor gets the registry populated before its first `<Viewer>` /
// `<Editor>` mounts — without this the registry is empty on the client
// (the server registers in its own module instance, which is unreachable
// from hydrated pages) and every `NodeRenderer` resolves to `null`. The
// `loaded` guard inside `../lib/bootstrap` keeps the side effect
// idempotent under HMR.
import '../lib/bootstrap'
import { setSharedAssetStorage } from '@pascal-app/core'
import { setSharedPresetStorage } from '@xiaohai/pascal-string-lights/preset-store'
import { useI18n } from '@pascal-app/editor/i18n'
import { type ReactNode, useEffect } from 'react'

if (typeof window !== 'undefined') {
  setSharedPresetStorage('/api/light-presets')
  const assetPath = (id: string) => `/api/scene-assets/${encodeURIComponent(id)}`
  setSharedAssetStorage({
    async read(id) {
      const response = await fetch(assetPath(id))
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`素材读取失败（${response.status}）`)
      return response.blob()
    },
    async write(id, file) {
      const response = await fetch(assetPath(id), { method: 'PUT', body: file })
      if (!response.ok) throw new Error(`素材保存失败（${response.status}）`)
    },
  })
}

export function ClientBootstrap({
  children,
  enableDevDiagnostics,
}: {
  children: ReactNode
  enableDevDiagnostics: boolean
}) {
  useI18n()
  useEffect(() => {
    if (!enableDevDiagnostics) return
    import('react-scan').then(({ scan }) => scan({ enabled: true }))
  }, [enableDevDiagnostics])
  return children
}
