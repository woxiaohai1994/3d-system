import type { AnyNode } from '@pascal-app/core'
import type { Box3, Matrix4 } from 'three'
import { createLampEnvelope } from './lamp-envelope'
import { makeLayout } from './layout'
import type { LightSettings } from './schema'

export function visitLightEnvelope(
  settings: LightSettings,
  world: Matrix4,
  bulbBounds: Box3,
  check: Parameters<typeof createLampEnvelope>[3],
  nodes?: Readonly<Record<string, AnyNode>>,
  checkFullPath = false,
  contact = check,
) {
  const layout = makeLayout(settings, nodes, checkFullPath)
  const envelope = createLampEnvelope(settings, world, bulbBounds, check, contact)
  if (settings.cableVisible) {
    for (const run of layout.runs)
      for (let i = 1; i < run.length; i++) envelope.wire(run[i - 1]!, run[i]!)
  }
  for (const bulb of layout.bulbs) envelope.lamp(bulb)
  return layout
}
