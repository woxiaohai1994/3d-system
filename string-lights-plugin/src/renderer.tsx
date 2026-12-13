'use client'

import {
  type AnyNodeId,
  getScenePlaybackTime,
  registerScenePlaybackSampler,
  sceneRegistry,
  useLiveNodeOverrides,
  useLiveTransforms,
  useRegistry,
  useScene,
} from '@pascal-app/core'
import {
  registerEmitters,
  useAssetUrl,
  useGLTFKTX2,
  useNodeEvents,
  useViewer,
} from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import {
  Component,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Group, Matrix4, Mesh, type Object3D } from 'three'
import { setAssetError, setAssetMaterials } from './assets'
import { bulbHead } from './appearance'
import { bulbEmitters } from './emitters'
import { registerEffectPlayback } from './effect-playback'
import { buildLightGeometry, geometryKey, type LightGeometry } from './geometry'
import { createLightFade, lampLevel } from './light-fade'
import { liveLightContext, resolveLightNode } from './resolved-light'
import { LIGHT_KIND, type StringLightNode, type Vec3 } from './schema'
import { applyLightShading } from './shading'

class AssetBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; src: string },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    setAssetError(this.props.src, true)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
function Geometry({ node, model }: { node: StringLightNode; model?: Object3D }) {
  const shading = useViewer((s) => s.shading),
    textures = useViewer((s) => s.textures)
  const colorPreset = useViewer((s) => s.colorPreset),
    sceneTheme = useViewer((s) => s.sceneTheme)
  const timed = useViewer((s) => s.lightingTheme)
  const target = lampLevel(node.followSun === false ? null : timed) * node.brightness
  const fade = useRef(createLightFade(target))
  const intensity = useRef(target)
  const effectTime = useRef(0)
  const animationTime = useRef(0)
  const previous = useRef<{ geometry: LightGeometry; shape: string; model?: Object3D } | null>(null)
  const shape = useMemo(() => geometryKey(node), [node])
  // Palette/brightness/effect changes reuse GPU resources. Use the latest node
  // only when the layout or the loaded model changes.
  const geometry = useMemo(() => {
    const last = previous.current
    if (last && last.shape === shape && last.model === model) return last.geometry
    const next = buildLightGeometry(node, model)
    if (previous.current)
      next.transitionColors(previous.current.geometry.colors(), animationTime.current)
    next.animate(animationTime.current, effectTime.current, false, intensity.current)
    return next
  }, [shape, model, node])
  useLayoutEffect(() => {
    if (previous.current?.geometry === geometry) {
      geometry.updateLighting(node, animationTime.current, effectTime.current)
      geometry.animate(animationTime.current, effectTime.current, false, intensity.current)
    }
  }, [node, geometry])
  const depth = useViewer((s) => s.depthMode)
  const head = bulbHead(node)
  const diameter = node.bulbSize
  const source = useMemo(
    () => bulbEmitters(geometry, head, diameter, node.reachScale),
    [geometry, head, diameter, node.reachScale],
  )
  const scene = useThree((s) => s.scene)
  const illuminate =
    textures &&
    !depth &&
    shading === 'rendered' &&
    node.visible !== false &&
    !node.metadata?.lightDraft
  useEffect(
    () => (illuminate && source ? registerEmitters(scene, source) : undefined),
    [scene, source, illuminate],
  )
  useEffect(() => {
    previous.current = { geometry, shape, model }
    return () => geometry.dispose()
  }, [geometry, shape, model])
  useEffect(
    () => applyLightShading(geometry.group, shading, textures, colorPreset, sceneTheme),
    [geometry, shading, textures, colorPreset, sceneTheme],
  )
  useEffect(
    () =>
      registerEffectPlayback(node.id, node, () => {
        const colors = geometry.colors()
        return {
          settings: node,
          time: effectTime.current,
          bulbs: geometry.layout.bulbs.slice(0, 12).map((bulb, i) => ({
            phase: bulb.phase,
            color: colors[i]!,
          })),
        }
      }),
    [node, geometry],
  )
  useFrame(({ clock }, delta) => {
    if (getScenePlaybackTime() !== null) return
    animationTime.current = clock.elapsedTime
    effectTime.current += delta * (node.effectSpeed ?? 1) * (node.playbackRate ?? 1)
    const next = fade.current(target, delta)
    if (
      next !== intensity.current ||
      node.sway ||
      node.effect !== 'steady' ||
      geometry.isTransitioning()
    )
      geometry.animate(clock.elapsedTime, effectTime.current, false, next)
    intensity.current = next
  }, -0.1)
  useEffect(
    () =>
      registerScenePlaybackSampler((time) => {
        geometry.animate(
          time ?? animationTime.current,
          time === null
            ? effectTime.current
            : time * (node.effectSpeed ?? 1) * (node.playbackRate ?? 1),
          time !== null,
          time !== null ? target : intensity.current,
        )
      }),
    [geometry, node.effectSpeed, node.playbackRate, target],
  )
  return <primitive object={geometry.group} dispose={null} />
}
function Loaded({ node, url }: { node: StringLightNode; url: string }) {
  const model = useGLTFKTX2(url)
  const root = (Array.isArray(model) ? model[0]! : model).scene
  const src = node.asset?.src
  useEffect(() => {
    if (!src) return
    setAssetError(src, false)
    const names: string[] = []
    root.traverse((object) => {
      const mesh = object as Mesh
      if (mesh.isMesh) {
        names.push(mesh.name)
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
          names.push(material.name)
      }
    })
    setAssetMaterials(src, names)
  }, [src, root])
  return <Geometry node={node} model={root} />
}
export function LightVisual({ node }: { node: StringLightNode }) {
  const url = useAssetUrl(node.asset?.src ?? '')
  const fallback = <Geometry node={node} />
  if (!node.asset || !url) return fallback
  return (
    <AssetBoundary key={url} src={node.asset.src} fallback={fallback}>
      <Suspense fallback={fallback}>
        <Loaded node={node} url={url} />
      </Suspense>
    </AssetBoundary>
  )
}
export default function LightRenderer({ node }: { node: StringLightNode }) {
  const ref = useRef<Group>(null!)
  const override = useLiveNodeOverrides((s) => s.overrides.get(node.id))
  const transform = useLiveTransforms((s) => s.get(node.id as AnyNodeId))
  const [boundPath, setBoundPath] = useState<Partial<StringLightNode> | null>(null)
  const signature = useRef('')
  const previousPose = useRef<{
    node: StringLightNode
    host: Object3D
    nodes: unknown
    overrides: unknown
    surface: Matrix4
    light: Matrix4
  } | null>(null)
  const effective = useMemo(
    () => ({ ...node, ...boundPath, ...override }),
    [node, override, boundPath],
  )
  useRegistry(node.id as never, LIGHT_KIND as never, ref)
  const handlers = useNodeEvents(node as never, LIGHT_KIND as never)
  useEffect(() => {
    useScene.getState().clearDirty(effective.id as AnyNodeId)
  }, [effective])
  useFrame(() => {
    if (
      !ref.current ||
      (!node.anchors.length && !node.blend && !node.scatterAttachment) ||
      override?.points
    )
      return
    // Auto-fit spirals may hold hundreds of attachments on one post. The
    // settled model and its pose are unchanged during camera movement.
    const target =
      (node.quickMount === 'column' || node.mountsAtPoints) &&
      !node.blend &&
      node.surfaceTargets.length === 1
        ? node.surfaceTargets[0]
        : null
    const host = target ? sceneRegistry.nodes.get(target) : null
    if (host && target) {
      host.updateWorldMatrix(true, false)
      ref.current.updateWorldMatrix(true, false)
      const nodes = useScene.getState().nodes,
        overrides = useLiveNodeOverrides.getState().overrides
      const prev = previousPose.current
      if (
        signature.current &&
        prev &&
        prev.node === node &&
        prev.host === host &&
        prev.nodes === nodes &&
        prev.overrides === overrides &&
        prev.surface.equals(host.matrixWorld) &&
        prev.light.equals(ref.current.matrixWorld)
      )
        return
      previousPose.current = node.anchors.every((a) => a.nodeId === target)
        ? {
            node,
            host,
            nodes,
            overrides,
            surface: host.matrixWorld.clone(),
            light: ref.current.matrixWorld.clone(),
          }
        : null
    } else previousPose.current = null
    const resolved = resolveLightNode(node, liveLightContext()).node
    const path = {
      points: resolved.points,
      sag: resolved.sag,
      spanSag: resolved.spanSag,
      curve: resolved.curve,
      closed: resolved.closed,
      scatterFrame: resolved.scatterFrame,
    }
    const points = path.points
    ref.current.userData.lightSupportPoints = points
    const next = JSON.stringify({
      ...path,
      points: points.map((p) => p.map((v) => Math.round(v * 10000))),
    })
    if (next !== signature.current) {
      signature.current = next
      setBoundPath(path)
    }
  })
  useEffect(() => {
    if (node.anchors.length || node.blend || node.scatterAttachment) return
    signature.current = ''
    setBoundPath(null)
    if (ref.current) delete ref.current.userData.lightSupportPoints
  }, [node.anchors, node.blend, node.scatterAttachment])
  const rotation =
    transform?.rotation === undefined
      ? effective.rotation
      : ([effective.rotation[0], transform.rotation, effective.rotation[2]] as Vec3)
  return (
    <group
      ref={ref}
      {...handlers}
      position={transform?.position ?? effective.position}
      rotation={rotation}
      visible={node.visible !== false}
    >
      <LightVisual node={effective} />
    </group>
  )
}
