import { loadAssetUrl } from '@pascal-app/core'
import { useEffect, useState } from 'react'

/**
 * Resolves an asset:// URL to a blob URL for use with Three.js loaders.
 * Returns null while loading or if resolution fails.
 */
export function useAssetUrl(url: string, onMissing?: (src: string) => void): string | null {
  const [resolved, setResolved] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setResolved(null)
    loadAssetUrl(url).then((result) => {
      if (cancelled) return
      setResolved(result)
      if (!result && url) onMissing?.(url)
    })
    return () => {
      cancelled = true
    }
  }, [url, onMissing])

  return resolved
}
