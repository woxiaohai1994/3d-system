import {
  type AnyNodeId,
  getLevelElevations,
  type LevelNode,
  resolveLevelId,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { type Mesh, type Object3D } from 'three'
import { lerp } from 'three/src/math/MathUtils.js'
import { hideFromScene, showInScene } from '../../lib/scene-visibility'
import { applyShadowOnly, clearShadowOnly } from '../../lib/shadow-only'
import useViewer from '../../store/use-viewer'
import { RoofCutawayWalls } from '../roof/roof-cutaway-walls'
import { EXPLODED_GAP } from './level-utils'

// Levels currently in shadow-caster-only mode (solo hides them from the color
// passes but keeps their sun shadows). Tracked so we can restore layer masks
// exactly once on transition; apply re-runs every frame so meshes rebuilt
// while hidden (theme/texture changes) get re-hidden.
const shadowOnlyLevels = new WeakSet<Object3D>()

export const LevelSystem = () => {
  const cutawayObjects = useRef(new Set<Object3D>())
  const walls = useMemo(() => new RoofCutawayWalls(), [])
  useEffect(
    () => () => {
      for (const obj of cutawayObjects.current) showInScene(obj, 'roof-cutaway')
      cutawayObjects.current.clear()
      walls.releaseExcept(cutawayObjects.current)
    },
    [walls],
  )
  useFrame((_, delta) => {
    const nodes = useScene.getState().nodes
    const { levelMode, wallMode, selection, walkthroughMode, isExporting } = useViewer.getState()
    const selectedLevel = selection.levelId

    const levelElevations = getLevelElevations(nodes)
    type LevelEntry = {
      levelId: string
      index: number
      obj: NonNullable<ReturnType<typeof sceneRegistry.nodes.get>>
    }
    const entries: LevelEntry[] = []
    sceneRegistry.byType.level!.forEach((levelId) => {
      const obj = sceneRegistry.nodes.get(levelId)
      const level = nodes[levelId as LevelNode['id']] as LevelNode | undefined
      if (obj && level) {
        entries.push({
          levelId,
          index: level.level,
          obj,
        })
      }
    })

    const selectedIndex = selectedLevel
      ? entries.find((e) => e.levelId === selectedLevel)?.index
      : undefined
    for (const { levelId, index, obj } of entries) {
      const level = nodes[levelId as LevelNode['id']] as LevelNode | undefined
      const baseY = levelElevations.get(levelId)?.baseY ?? 0
      const explodedExtra = levelMode === 'exploded' ? index * EXPLODED_GAP : 0
      const targetY = baseY + explodedExtra

      // Clamped smoothing. The naive `lerp(y, target, delta*12)` multiplies
      // the error by |1 - 12*delta| per frame — DIVERGENT once a frame
      // exceeds ~166 ms (slow machines, headless GL, heavy scenes): levels
      // oscillated kilometers off-screen and the level-fit camera followed
      // (blank viewport). Clamping keeps every step a contraction: identical
      // feel at 60 fps, exact snap instead of overshoot on slow frames.
      obj.position.y = lerp(obj.position.y, targetY, Math.min(1, delta * 12))

      // Solo: hidden levels ABOVE the soloed one stay in the shadow map
      // (shadow-caster-only) so the sun still shadows the soloed floor through
      // them; levels below can't block the sun, so they plain-hide.
      const hidden = levelMode === 'solo' && Boolean(selectedLevel) && level?.id !== selectedLevel
      const castsWhileHidden = hidden && selectedIndex !== undefined && index > selectedIndex
      if (castsWhileHidden) {
        applyShadowOnly(obj)
        shadowOnlyLevels.add(obj)
        obj.visible = true
      } else {
        if (shadowOnlyLevels.has(obj)) {
          clearShadowOnly(obj)
          shadowOnlyLevels.delete(obj)
        }
        obj.visible = !hidden
      }
    }
    const revealing = wallMode === 'cutaway' && !walkthroughMode && !isExporting
    if (!revealing && !cutawayObjects.current.size) return
    const active = new Set<Object3D>()
    if (revealing) {
      const selectedRoofs = new Set<string>()
      for (const id of selection.selectedIds) {
        let node = nodes[id as AnyNodeId]
        while (node && node.type !== 'level') {
          if (node.type === 'roof') selectedRoofs.add(node.id)
          if (!node.parentId) break
          node = nodes[node.parentId as AnyNodeId]
        }
      }
      for (const id of sceneRegistry.byType.roof ?? []) {
        const roof = nodes[id as AnyNodeId]
        const group = sceneRegistry.nodes.get(id)
        if (!group || !roof?.visible || selectedRoofs.has(id)) continue
        if (selectedLevel && resolveLevelId(roof, nodes) !== selectedLevel) continue
        group.traverse((obj) => {
          if (obj.name === 'roof-cutaway-walls') return
          active.add(obj)
          if (!cutawayObjects.current.has(obj)) hideFromScene(obj, 'roof-cutaway')
        })
        const merged = group.getObjectByName('merged-roof') as Mesh | undefined
        if (merged?.isMesh) walls.update(merged)
        for (const segment of group.getObjectByName('painted-segments')?.children ?? [])
          if ((segment as Mesh).isMesh) walls.update(segment as Mesh)
      }
    }
    for (const obj of cutawayObjects.current) if (!active.has(obj)) showInScene(obj, 'roof-cutaway')
    cutawayObjects.current = active
    walls.releaseExcept(active)
  }, 5) // Using a lower priority so it runs after transforms from other systems have settled
  return null
}
