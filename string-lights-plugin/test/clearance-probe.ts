import { type AnyNodeId, useScene } from '@pascal-app/core'
import { createPlacementClearance } from '@pascal-app/editor/surfaces'
import { type ModelSurfaceProximity, repeatedSurfaceContact } from '@pascal-app/viewer'
import type { Box3, Line3, Matrix4 } from 'three'
import { measuredShells } from '../src/bulb-shape'
import { lampCycleTime, lampMatrix, lampSweep } from '../src/lamp-envelope'
import type { Lamp } from '../src/layout'
import { emptyLayoutHint } from '../src/layout-hint'
import type { LightSettings } from '../src/schema'
import { visitLightEnvelope } from '../src/surface-clearance'

type SurfaceProximity = (
  segment: Line3,
  radius: number,
  skipId?: string | ReadonlySet<string>,
) => ModelSurfaceProximity | null

export function checkLightSurfaceClearance(
  settings: LightSettings,
  world: Matrix4,
  bulbBounds: Box3,
  proximity: SurfaceProximity,
  mode: 'all' | 'first' = 'all',
) {
  // The wire and bracket can seat into their support. Keep full bulb checks, and
  // re-query other objects so the nearest contact never hides a second hit.
  const seated =
    (settings.quickMount === 'column' && settings.winding?.seated) ||
    settings.boundary?.taut ||
    ((settings.quickMount === 'window' || settings.quickMount === 'door') && settings.frameSeat) ||
    (settings.quickMount === 'fence' && settings.railSeat) ||
    (settings.quickMount === 'rim' && settings.boundary?.rim)
  const owner = seated && settings.surfaceTargets[0]
  const supports =
    owner &&
    ((settings.quickMount === 'fence' && settings.railSeat?.run) || settings.boundary?.taut)
      ? new Set(
          settings.anchors
            .map((a) => a.nodeId)
            .filter((id) => settings.surfaceTargets.includes(id)),
        )
      : undefined
  // A roof may render as a single merged mesh. Register its owning shell
  // for wire contact only. Body and neighbouring slope checks stay active.
  if (supports && settings.quickMount === 'eave') {
    const nodes = useScene.getState().nodes
    for (const id of [...supports]) {
      const host = nodes[id as AnyNodeId]
      if (host?.type === 'roof-segment' && host.parentId) supports.add(host.parentId)
    }
  }
  let seating = false
  const { check, result } = createPlacementClearance((segment, radius) => {
    const hit = proximity(segment, radius)
    if (
      !seating ||
      !owner ||
      !hit ||
      !(supports ? supports.has(hit.targetId) : hit.targetId === owner) ||
      radius - hit.distance > 0.01001
    )
      return hit
    return proximity(segment, radius, supports ?? owner)
  })
  const test: typeof check = (...args) => {
    if (mode === 'all' || !result.collisions) check(...args)
  }
  // Probe the full drawn path for geometry regressions, including hidden spans.
  const layout = visitLightEnvelope(
    settings,
    world,
    bulbBounds,
    test,
    undefined,
    !settings.quickMount,
    owner
      ? (...args) => {
          seating = true
          try {
            test(...args)
          } finally {
            seating = false
          }
        }
      : test,
  )
  const clipIssue = layout.bulbs.find((b) => b.clip?.issue)?.clip?.issue
  return {
    ...result,
    clipIssue,
    ...checkLampContacts(settings, bulbBounds, layout.bulbs),
    empty: emptyLayoutHint(settings, layout),
    hasBulbs: layout.bulbs.length > 0,
  }
}

function checkLampContacts(settings: LightSettings, bulbBounds: Box3, bulbs: Lamp[]) {
  const shells = measuredShells(settings)
  let lampTime = 0
  const lampContact =
    shells &&
    repeatedSurfaceContact(
      shells,
      bulbBounds,
      bulbs.map((lamp) => lampMatrix(settings, lamp, 0)),
      lampSweep(settings, bulbs, 'shared'),
      (phase) => {
        lampTime = lampCycleTime(settings, phase)
      },
    )
  return { lampContact, lampTime }
}
