'use client'

import type { AnyNode, AnyNodeId } from '@pascal-app/core'
import { getLevelElevations, getScenePlaybackTime, sceneRegistry, useScene } from '@pascal-app/core'
import { registerEmitters, useViewer } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Color, Group } from 'three'
import { type WallMount, washEmitters } from './wash'
import { type WashSettings, wallRows, washSettings } from './wash-settings'

const pairs = [
  ['#ffad57', '#ffad57'],
  ['#ff1611', '#19ff68'],
  ['#ff6422', '#a853ff'],
  ['#ff1524', '#2d5eff'],
  ['#bbdfff', '#bbdfff'],
]
function Wash({
  host,
  state,
  level,
  mounts,
}: {
  host: AnyNode
  state: WashSettings
  level: string
  mounts?: WallMount[] | undefined
}) {
  const phase = useViewer((s) => s.lightingTheme ?? s.sceneTheme)
  const lightFactor = !state.timed || phase === 'night' ? 0.345 : phase === 'sunset' ? 0.21 : 0
  const strength = state.enabled ? state.strength : 0
  const colors = pairs[state.palette] ?? pairs[0]!
  const enabled = useViewer((v) => v.textures && !v.depthMode && v.shading === 'rendered')
  const scene = useThree((s) => s.scene)
  const group = useMemo(() => new Group(), [])
  const rows = useMemo(
    () => (host.type === 'wall' ? wallRows(host, state.reverse) : (state.rows ?? [])),
    [host, state],
  )
  const wash = useMemo(
    () => washEmitters(group, rows, state.distance, mounts),
    [group, rows, state.distance, mounts],
  )
  useEffect(
    () => (enabled && wash.centers.count ? registerEmitters(scene, wash) : undefined),
    [scene, wash, enabled],
  )
  const tween = useRef({
    start: [new Color(), new Color()],
    end: [new Color(), new Color()],
    current: [new Color(0), new Color(0)],
    angle: 52,
    spread: 0,
    target: 0,
    written: null as typeof wash | null,
    elapsed: 1,
    duration: 0,
    delay: 0,
    lightFactor: -1,
  })
  useEffect(() => {
    const fade = tween.current
    fade.written = null
    fade.spread = fade.angle
    fade.target = state.angle
    const brightness = strength * (0.48 / Math.tan((state.angle * Math.PI) / 360)) * lightFactor * 3
    for (let i = 0; i < 2; i++) {
      fade.start[i]!.copy(fade.current[i]!)
      fade.end[i]!.set(colors[i]!).multiplyScalar(brightness)
    }
    fade.delay = brightness > 0 && fade.lightFactor === 0 ? 0.32 : 0
    fade.duration = fade.lightFactor === -1 ? 0 : fade.lightFactor === lightFactor ? 0.78 : 1.08
    fade.elapsed = 0
    fade.lightFactor = lightFactor
  }, [colors, strength, lightFactor, state.angle])
  useFrame((_, dt) => {
    const fade = tween.current
    fade.elapsed = Math.min(fade.delay + fade.duration, fade.elapsed + Math.min(0.065, dt))
    const t =
      fade.duration === 0 || getScenePlaybackTime() !== null
        ? 1
        : Math.max(0, (fade.elapsed - fade.delay) / fade.duration)
    const k = t * t * (3 - 2 * t)
    fade.angle = fade.spread + (fade.target - fade.spread) * k
    for (let i = 0; i < 2; i++) fade.current[i]!.lerpColors(fade.start[i]!, fade.end[i]!, k)
    const frame = sceneRegistry.nodes.get(level)
    group.visible = !!frame && enabled && (strength > 0 || t < 1) && (lightFactor > 0 || t < 1)
    for (let p = frame; p; p = p.parent ?? undefined) if (!p.visible) group.visible = false
    if (!frame || !group.visible) return
    frame.updateWorldMatrix(true, false)
    group.matrix.copy(frame.matrixWorld)
    group.matrixWorldNeedsUpdate = true
    wash.beam!.cosine = Math.cos((fade.angle * Math.PI) / 360)
    if (t === 1 && fade.written === wash) return
    fade.written = t === 1 ? wash : null
    for (let i = 0; i < wash.power.count; i++) {
      const color = fade.current[i % 2]!
      wash.power.setXYZ(i, color.r, color.g, color.b)
    }
    wash.power.needsUpdate = true
  }, -1)
  return <primitive object={group} matrixAutoUpdate={false} />
}

export function WallWashes() {
  const sets = useScene((s) => s.nodes)
  const fixtures = useMemo(() => {
    const result = []
    for (const host of Object.values(sets)) {
      if (
        (host.type !== 'building' && host.type !== 'wall') ||
        !host.visible ||
        !host.metadata?.wallWash
      )
        continue
      const state = washSettings.safeParse(host.metadata.wallWash)
      if (!state.success) continue
      const levels =
        host.type === 'building' ? host.children.map((id) => sets[id as AnyNodeId]) : []
      const level =
        host.type === 'wall'
          ? host.parentId
          : levels.find((n) => n?.type === 'level' && n.level === 0)?.id
      if (!level) continue
      result.push({ host, level, state: state.data })
    }
    const walls = result.filter((f) => f.host.type === 'wall')
    if (!walls.length) return result
    const levels = getLevelElevations(sets)
    const byBuilding = new Map<string, WallMount[]>()
    for (const { host, level, state } of walls) {
      const floor = levels.get(level)
      if (host.type !== 'wall' || !floor?.buildingId) continue
      const mounts = byBuilding.get(floor.buildingId) ?? []
      for (const row of wallRows(host, state.reverse)) mounts.push({ row, baseY: floor.baseY })
      byBuilding.set(floor.buildingId, mounts)
    }
    return result.map((f) => {
      const base = levels.get(f.level)?.baseY ?? 0
      const mounts = byBuilding
        .get(f.host.id)
        ?.map(({ row, baseY }) => ({ row, baseY: baseY - base }))
      return { ...f, mounts }
    })
  }, [sets])
  return (
    <>
      {fixtures.map((f) => (
        <Wash key={f.host.id} {...f} />
      ))}
    </>
  )
}
