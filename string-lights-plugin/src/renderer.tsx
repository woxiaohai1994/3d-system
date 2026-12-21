'use client'
import { Vector3 } from 'three'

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
  markPureRaycast,
  sceneLightsEnabled,
  sunHeight,
  duskAmount,
  useSceneAtmosphere,
  getSceneLook,
  productProgram,
  productPalettes,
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
import type { Group, Matrix4, Mesh, Object3D } from 'three'
import { registerLampModel, setAssetError, setAssetMaterials, useLightAssets } from './assets'
import { registerEffectPlayback } from './effect-playback'
import { bulbEmitters } from './emitters'
import { buildLightGeometry, geometryKey, type LightGeometry } from './geometry'
import { lightHitArea } from './light-pick'
import { useLayerView } from './light-layers'
import { createLightFade } from './light-fade'
import { liveLightContext, resolveLightNode } from './resolved-light'
import { LIGHT_KIND, type LightSettings, type StringLightNode, type Vec3 } from './schema'
import { applyLightShading } from './shading'
import { useLightEnvironment } from './use-light-environment'

class AssetBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; src: string; url: string },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    // Drei caches failed requests as well as successful models.
    useGLTFKTX2.clear(this.props.url)
    setAssetError(this.props.src, true)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
function Geometry({ node: original, model }: { node: StringLightNode; model?: Object3D }) {
  const scene = useThree((s) => s.scene)
  const overrideEffect = useScene(() => getSceneLook().effect !== 'original')
  const palette = useScene(() => getSceneLook().palette)
  const lastPalette = useRef(palette)
  const node = useMemo(
    () => ({
      ...original,
      ...(overrideEffect ? { effect: 'steady' as const } : {}),
      ...(palette !== 'original'
        ? { colors: productPalettes[palette], colorRule: 'sequence' as const }
        : {}),
    }),
    [original, overrideEffect, palette],
  )
  const sky = useSceneAtmosphere()
  const daylight = () => (!sky || node.followSun === false ? 1 : duskAmount(sunHeight(sky)))
  const fade = useRef(createLightFade(node.brightness))
  const intensity = useRef(daylight() * node.brightness)
  const effectTime = useRef(0)
  const animationTime = useRef(0)
  const previous = useRef<{
    geometry: LightGeometry
    shape: string
    model?: Object3D
    environment: unknown
  } | null>(null)
  const environment = useLightEnvironment(node)
  const shape = useMemo(
    () => geometryKey({ ...node, metadata: undefined, visible: undefined } as LightSettings),
    [node],
  )
  // Palette/brightness/effect changes reuse GPU resources. Use the latest node
  // only when the layout or the loaded model changes.
  const geometry = useMemo(() => {
    const last = previous.current
    if (last && last.shape === shape && last.model === model && last.environment === environment)
      return last.geometry
    const next = buildLightGeometry(node, model, productProgram(scene), node.bulbHead === 's14' ? 0 : 1)
    if (last && last.environment === environment)
      next.transitionColors(last.geometry.colors(), animationTime.current)
    next.animate(animationTime.current, effectTime.current, false, intensity.current)
    return next
  }, [shape, model, node, environment, scene])
  useLayoutEffect(() => {
    if (previous.current?.geometry === geometry) {
      geometry.updateLighting(
        node,
        animationTime.current,
        effectTime.current,
        lastPalette.current !== palette,
      )
      lastPalette.current = palette
      geometry.animate(animationTime.current, effectTime.current, false, intensity.current)
    }
  }, [node, geometry, palette])
  const lights = useViewer(sceneLightsEnabled)
  const head = node.bulbHead
  const diameter = node.bulbSize
  const overhead = head === 'c9' && node.fixture === 'clip'
  const source = useMemo(
    () => bulbEmitters(geometry, head, diameter, node.reachScale, overhead, node.id),
    [geometry, head, diameter, node.reachScale, overhead, node.id],
  )
  // Commit the warm spill calibration with the matching instance colors.
  // Reading a pending site patch here would tint the previous palette for a frame.
  useLayoutEffect(() => {
    if (source)
      source.warm =
        palette === 'warm' ||
        (palette === 'original' &&
          node.colors.length === 1 &&
          ['#ffdc98', '#ffdb94'].includes(node.colors[0]!.toLowerCase()))
  }, [palette, source, node.colors])
  const illuminate = lights && node.visible !== false && !node.metadata?.lightDraft
  useLayoutEffect(
    () => (illuminate && source ? registerEmitters(scene, source) : undefined),
    [scene, source, illuminate],
  )
  const viewport = useThree((s) => s.get)
  useLayoutEffect(() => {
    if (node.metadata?.lightDraft) return
    const root = geometry.group
    const original = root.raycast
    root.raycast = markPureRaycast(
      lightHitArea(geometry.layout, node.cableVisible, () => viewport().size.height),
    )
    return () => {
      root.raycast = original
    }
  }, [geometry, node.cableVisible, node.metadata?.lightDraft, viewport])
  const activeGeometry = useRef<LightGeometry | null>(null)
  useEffect(() => {
    activeGeometry.current = geometry
    previous.current = { geometry, shape, model, environment }
    return () => {
      activeGeometry.current = null
      // A Strict Mode cleanup can be followed by a synchronous remount of this geometry.
      queueMicrotask(() => {
        if (activeGeometry.current !== geometry) geometry.dispose()
      })
    }
  }, [geometry, shape, model, environment])
  useLayoutEffect(() => applyLightShading(geometry.group), [geometry])
  useEffect(
    () =>
      registerEffectPlayback(node.id, node, () => {
        const colors = geometry.colors()
        return {
          settings: node,
          time: effectTime.current,
          bulbs: geometry.layout.bulbs.slice(0, 12).map((bulb, i) => ({
            station: bulb.station,
            phase: bulb.phase,
            color: colors[i]!,
          })),
        }
      }),
    [node, geometry],
  )
  const lod = useRef({ t: -1, p: new Vector3(), q: new Vector3(), full: false, tier: 0 })
  useFrame(({ clock, camera, gl }, delta) => {
    const sample = lod.current
    const view = useViewer.getState()
    const full = view.isExporting || view.renderContext !== 'editor' || view.selection.selectedIds.includes(node.id)
    if (!model && full) {
      sample.full = true
      geometry.setDetail(2)
    } else if (!model && (sample.full || clock.elapsedTime - sample.t > 0.16)) {
      sample.full = false
      sample.t = clock.elapsedTime
      geometry.group.worldToLocal(camera.getWorldPosition(sample.p))
      let d = Infinity
      for (const b of geometry.layout.bulbs)
        d = Math.min(d, sample.q.fromArray(b.position).distanceToSquared(sample.p))
      const px =
        (node.bulbSize * gl.domElement.height * Math.abs(camera.projectionMatrix.elements[5]!) * 0.5) /
        (camera.projectionMatrix.elements[15] === 1 ? 1 : Math.max(0.001, Math.sqrt(d)))
      const large = node.bulbHead === 's14'
      const near = (large ? 42 : 9) * (sample.tier === 2 ? 0.85 : 1)
      const distant = (large ? 9 : 1.6) * (sample.tier === 0 ? 1 : 0.85)
      const tier = px > near ? 2 : px > distant ? 1 : 0
      sample.tier = tier
      geometry.setDetail(tier)
    }
    if (getScenePlaybackTime() !== null) return
    animationTime.current = clock.elapsedTime
    if (!useLayerView.getState().paused)
      effectTime.current += delta * (node.effectSpeed ?? 1) * (node.playbackRate ?? 1)
    const faded = fade.current(node.brightness, delta) * daylight()
    const next = node.brightness === 0 ? 0 : faded
    if (
      next !== intensity.current ||
      node.sway ||
      node.effect !== 'steady' ||
      geometry.isTransitioning()
    )
      geometry.animate(animationTime.current, effectTime.current, false, next)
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
          time !== null ? daylight() * node.brightness : intensity.current,
        )
      }),
    [geometry, node.effectSpeed, node.playbackRate, node.brightness, node.followSun, sky],
  )
  return <primitive object={geometry.group} dispose={null} />
}
function Loaded({ node, url }: { node: StringLightNode; url: string }) {
  const model = useGLTFKTX2(url)
  const root = (Array.isArray(model) ? model[0]! : model).scene
  const src = node.asset?.src
  useLayoutEffect(() => {
    if (src) return registerLampModel(node.id, src, root)
  }, [node.id, src, root])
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
  // Resolve the URL in a fresh hook when switching sources. A previous
  // URL must never supply the geometry for the next model, even for one frame.
  const attempt = useLightAssets((s) => (node.asset ? (s.attempts[node.asset.src] ?? 0) : 0))
  return node.asset ? (
    <ModelVisual key={`${node.asset.src}:${attempt}`} node={node} />
  ) : (
    <Geometry node={node} />
  )
}
function missingModel(src: string) {
  setAssetError(src, true)
}
function ModelVisual({ node }: { node: StringLightNode }) {
  const url = useAssetUrl(node.asset?.src ?? '', missingModel)
  const fallback = <Geometry node={node} />
  if (!node.asset || !url) return fallback
  return (
    <AssetBoundary key={url} url={url} src={node.asset.src} fallback={fallback}>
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
  const isolatedOut = useLayerView((s) => !!s.solo && !s.solo.has(node.id))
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
    () => ({ ...node, ...boundPath, ...override, ...(isolatedOut && { visible: false }) }),
    [node, override, boundPath, isolatedOut],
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
      (node.quickMount === 'column' ||
        node.foliage ||
        node.mountsAtPoints ||
        node.mode === 'wrap' ||
        (node.scatterAttachment && node.scatterAttachment.nodeId === node.surfaceTargets[0])) &&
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
      tangents: resolved.tangents,
      spanKinds: resolved.spanKinds,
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
      visible={effective.visible !== false}
    >
      <LightVisual node={effective} />
    </group>
  )
}
