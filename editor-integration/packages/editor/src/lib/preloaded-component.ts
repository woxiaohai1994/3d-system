import type { LazyComponent } from '@pascal-app/core'
import type { ComponentType } from 'react'

// React.lazy suspends on its first render even when import() has already
// resolved. Only choose a synchronous component before a new mount.
const ready = new WeakMap<LazyComponent, ComponentType>()
export function preloadedComponent(loader: LazyComponent) {
  return ready.get(loader)
}
export async function preloadComponent(loader: LazyComponent) {
  const module = await loader()
  ready.set(loader, module.default)
}
