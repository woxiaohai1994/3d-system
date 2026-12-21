'use client'
import {
  type AnyNodeId,
  registerScenePlaybackSampler,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import {
  getSceneLook,
  indoorAmount,
  registerEmitters,
  type SceneLook,
  sceneLightsEnabled,
  sunHeight,
  useSceneAtmosphere,
  useViewer,
} from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  Color,
  InstancedBufferAttribute,
  type Mesh,
  type MeshLambertMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type Scene,
} from 'three'

type GlassMaterial = MeshStandardMaterial | MeshLambertMaterial
function roomLighting(scene: Scene) {
  const windows = new Map<
    string,
    { host: Object3D; side: number; power: InstancedBufferAttribute; release: () => void }
  >()
  const glass = new Map<Mesh, { base: GlassMaterial; lit: GlassMaterial }>()
  const warm = new Color('#ffae60'),
    white = new Color('#e9f3ff')
  const active = new Set<string>()
  const panes = new Set<Mesh>()
  function releaseUnused() {
    for (const [id, w] of windows)
      if (!active.has(id)) {
        w.release()
        windows.delete(id)
      }
    for (const [mesh, m] of glass)
      if (!panes.has(mesh)) {
        if (mesh.material === m.lit) mesh.material = m.base
        m.lit.dispose()
        glass.delete(mesh)
      }
  }
  let lastSun = -2
  let lastLook: SceneLook | null = null
  let lastGraph: ReturnType<typeof useScene.getState>['nodes'] | undefined
  let registry = -1
  let geometry = -1
  let appearance = ''
  let building = true
  return (look: SceneLook | null, sun = -1) => {
    const nodes = useScene.getState().nodes
    const state = useViewer.getState()
    const revision = state.geometryRevision
    const pending = useScene.getState().dirtyNodes.size > 0
    // Windows rebuild incrementally after a change of material. Their parent
    // stays registered even when all child glass meshes have been replaced.
    const nextAppearance = `${state.textures}:${state.colorPreset}`
    const changed = nextAppearance !== appearance || pending || building
    building = pending
    appearance = nextAppearance
    if (
      sun === lastSun &&
      look === lastLook &&
      nodes === lastGraph &&
      sceneRegistry.revision === registry &&
      geometry === revision &&
      !changed
    )
      return
    lastSun = sun
    lastLook = look
    lastGraph = nodes
    registry = sceneRegistry.revision
    geometry = revision
    active.clear()
    panes.clear()
    if (look)
      for (const id of [
        ...(sceneRegistry.byType.window ?? []),
        ...(sceneRegistry.byType.door ?? []),
      ]) {
        // Sunrise and sunset must not resize the entire product light field.
        // Automatic windows retain their slots at zero power during the day.
        const mode = look.windows[id] ?? look.indoor
        if (mode === 'off') continue
        const amount = indoorAmount(look, sun, id)
        const tint = mode === 'white' ? white : warm
        const node = nodes[id as AnyNodeId]
        const host = sceneRegistry.nodes.get(id)
        if (
          !host ||
          (node?.type !== 'window' && node?.type !== 'door') ||
          node.visible === false ||
          !node.parentId
        )
          continue
        const wall = nodes[node.parentId as AnyNodeId]
        if (wall?.type !== 'wall') continue
        const glazing: Mesh[] = []
        host.traverse((child) => {
          if (
            child.userData.slotId === 'glass' &&
            ((child as Mesh).material as GlassMaterial)?.emissive?.isColor
          )
            glazing.push(child as Mesh)
        })
        if (!glazing.length) continue
        const side = wall.frontSide === 'interior' ? 1 : -1
        let w = windows.get(id)
        if (!w || w.host !== host || w.side !== side) {
          w?.release()
          const power = new InstancedBufferAttribute(new Float32Array(6), 3)
          const release = registerEmitters(scene, {
            mesh: host,
            centers: new InstancedBufferAttribute(
              new Float32Array([0, 0.25, side * 0.69, 0, -0.1, -side * 0.36]),
              3,
            ),
            power,
            reach: 2.45,
            radius: 0,
            intensity: 0.087,
          })
          w = { host, side, power, release }
          windows.set(id, w)
        }
        active.add(id)
        const level = amount * Math.min(1, 0.55 + node.width * 0.32)
        const value = level * 1.28
        if (
          w.power.getX(0) !== Math.fround(value * tint.r) ||
          w.power.getZ(0) !== Math.fround(value * tint.b)
        ) {
          w.power.setXYZ(0, value * tint.r, value * tint.g, value * tint.b)
          w.power.setXYZ(1, value * tint.r * 0.42, value * tint.g * 0.42, value * tint.b * 0.42)
          w.power.needsUpdate = true
        }
        if (!amount) continue
        for (const mesh of glazing) {
          const base = mesh.material as GlassMaterial
          let m = glass.get(mesh)
          if (!m || m.lit !== base) {
            m?.lit.dispose()
            m = { base, lit: base.clone() }
            glass.set(mesh, m)
            mesh.material = m.lit
          }
          panes.add(mesh)
          m.lit.emissive.copy(tint)
          m.lit.emissiveIntensity = level * 0.83
          m.lit.opacity = Math.max(m.base.opacity, level * 0.47)
        }
      }
    releaseUnused()
  }
}

export function IndoorLighting() {
  const sky = useSceneAtmosphere()
  const scene = useThree((s) => s.scene)
  const update = useMemo(() => roomLighting(scene), [scene])
  const refresh = useMemo(
    () => () => {
      const enabled = sceneLightsEnabled(useViewer.getState())
      update(enabled ? getSceneLook() : null, sunHeight(sky))
    },
    [sky, update],
  )
  useEffect(() => {
    const release = registerScenePlaybackSampler(refresh, -5)
    return () => {
      release()
      update(null)
    }
  }, [refresh, update])
  useFrame(refresh, 10.5)
  return null
}
