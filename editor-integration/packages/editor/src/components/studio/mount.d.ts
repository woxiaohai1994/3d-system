import type { SiteNode } from '@pascal-app/core'
import type { Scene } from 'three'
import type { ViewportSource } from './viewport-source'
export function mount(
  frame: HTMLIFrameElement,
  options: {
    scene: Scene
    gl: unknown
    site: SiteNode
    source: ViewportSource
    save: (value: unknown) => void
    close: () => void
    white: boolean
    alive: () => boolean
  },
): Promise<() => void>
