import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
  return () => observer.disconnect()
}

export function useChineseViewerText() {
  return useSyncExternalStore(
    subscribe,
    () => /^zh(?:-|$)/i.test(document.documentElement.lang),
    () => false,
  )
}
