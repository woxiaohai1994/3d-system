import {
  getScenePlaybackTime,
  registerScenePlaybackSampler,
  sceneRegistry,
  useInteractive,
  useLiveTransforms,
  useScene,
} from '@pascal-app/core'
import { type RootState, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
} from 'three/webgpu'
import * as THREE from 'three/webgpu'
import { getEnvironmentBrightness } from '../../lib/environment-brightness'
import { SHADOW_ONLY_LAYER } from '../../lib/layers'
import { createOutdoorLight } from '../../lib/outdoor-light'
import { pausedViewports, playbackShadows } from '../../lib/scene-output'
import { getSceneTheme } from '../../lib/scene-themes'
import { ShadowBounds } from '../../lib/shadow-bounds'
import useViewer from '../../store/use-viewer'
import { SceneLighting } from '../../systems/item-light/scene-lighting'
import { useSceneAtmosphere } from './scene-atmosphere'

// Diagnostic toggle: `?disable=shadows` skips the shadow-map render pass
// (which doubles draw calls for every shadow-casting mesh) so you can
// isolate how much of the baseline GPU cost is shadows vs. raw geometry.
const SHADOWS_DISABLED =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('disable') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('shadows')

// Diagnostic toggle: `?debug=shadowcamera` draws a CameraHelper for each
// shadow camera so the building-fit frustum (and thus shadow texel density)
// can be inspected while tuning margins/bias.
const SHADOW_CAMERA_DEBUG =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('debug') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('shadowcamera')

// Shadow darkness for the bright key lights (themes drive most lights past
// intensity 1). Runs high so shadowed areas actually lose the sun's
// contribution — the ambient/hemisphere/IBL stack provides the fill. The old
// 0.55 clamp leaked 45% of the key light into shadow and flattened interiors;
// 0.9 read too heavy in review.
const MAX_SHADOW_INTENSITY = 0.75

// `normalBias` is measured in world units. The previous 0.3 moved shadow
// lookups 30 cm off their surfaces, visibly detaching wall shadows at the
// floor; 0.07 and below still acnes on the building-fit 1024 map (large
// texels), so 0.08 is the smallest acne-free value at that resolution — even
// with the depth bias at -0.0005 (which is itself needed: 0.08 alone still
// showed faint acne at -0.0001).
const SHADOW_DEPTH_BIAS = -0.0005
const SHADOW_NORMAL_BIAS = 0.08

// Shadow frustum framing. The frustum is fit to the BUILDING geometry (not the
// camera): we union the bounds of all registered scene nodes, fit a sphere, and
// size the directional light's ortho shadow camera to that sphere plus a margin.
// This keeps shadows anchored to the building and a bit of surrounding ground no
// matter how the user zooms or pans — fixing the previous camera-following
// behaviour that fell apart when zoomed out (frustum too small) or zoomed into
// an empty corner (frustum centred on nothing).
//
// `site` nodes (the ground/site plane, which can be arbitrarily large) are
// excluded so they don't blow the frustum up to cover the whole lot.
const SHADOW_EXCLUDED_TYPES = ['site'] as const
// How often (seconds) to recompute building bounds. Bounds only change while
// editing, so we throttle the (subtree-walking) union instead of doing it every
// frame.
const BOUNDS_REFRESH_INTERVAL = 0.4
// Extra coverage around the building bounds — the "and a bit nearby" margin so
// shadows don't get clipped right at the walls. Scales with building size.
const SHADOW_MARGIN_SCALE = 1.15
const SHADOW_MARGIN = 3
// Gap between the building bounds sphere and the light / near plane.
const SHADOW_BACKOFF = 10
// Fallback radius when the scene has no building geometry yet (empty scene).
const SHADOW_FALLBACK_RADIUS = 30

export function Lights() {
  const sceneTheme = useViewer((state) => state.lightingTheme ?? state.sceneTheme)
  const theme = getSceneTheme(sceneTheme)
  const shadows = useViewer((state) => state.shadows)
  const atmosphere = useSceneAtmosphere()
  const lightSlots = useMemo(
    () => Array.from({ length: atmosphere ? 2 : theme.lights.length }, (_, index) => index),
    [atmosphere, theme.lights.length],
  )

  const lightRefs = useRef<Array<DirectionalLight | null>>([])
  const shadowCamera = useRef<OrthographicCamera>(null)
  // Initial ortho half-size; overridden each refresh to fit the building.
  const shadowCameraSize = 50

  // Building bounds the shadow frustum is fit to, recomputed on an interval.
  const shadowFocus = useRef(new THREE.Vector3()) // sphere centre
  const shadowRadius = useRef(SHADOW_FALLBACK_RADIUS) // sphere radius
  const animatedSun = useRef(new THREE.Vector3())
  const shadowDir = useRef(new THREE.Vector3()) // scratch: key-light direction
  const shadowBounds = useMemo(() => new ShadowBounds(), [])
  const boundsBox = useRef(new THREE.Box3()) // scratch: union AABB
  const boundsSphere = useRef(new THREE.Sphere()) // scratch: fitted sphere
  const lastBoundsTime = useRef(-1) // last refresh timestamp (-1 = never)
  const shadowSample = useRef<number | null>(null)
  const lastShadowDraw = useRef(-Infinity)
  const cachedScene = useRef({
    nodes: useScene.getState().nodes,
    geometry: -1,
    registry: -1,
    items: useInteractive.getState(),
  })
  const cachedDirection = useRef(new THREE.Vector3())
  const shadowHelpers = useRef<Array<THREE.CameraHelper | null>>([])

  const hemiRef = useRef<HemisphereLight>(null)
  const ambientRef = useRef<AmbientLight>(null)

  const initialized = useRef(false)
  const keyShadowStrength = useRef(1)
  const lightTargets = useRef<THREE.Color[]>([])

  const sampleOutdoor = useMemo(createOutdoorLight, [])
  const targets = useMemo(
    () => ({
      hemiSky: new THREE.Color(),
      hemiGround: new THREE.Color(),
      ambColor: new THREE.Color(),
    }),
    [],
  )

  const get = useThree((state) => state.get)
  const update = useCallback(
    (state: RootState, delta: number, deterministic = false) => {
      // Clamp delta to avoid huge jumps on tab switch.
      const viewer = useViewer.getState()
      const timed = viewer.lightingTheme != null
      const dt = timed ? 1 - Math.exp(-Math.min(delta, 0.07) * 2.65) : Math.min(delta, 0.1) * 4

      const outdoor = atmosphere && sampleOutdoor(atmosphere, !viewer.textures && !viewer.depthMode)
      const requested = getEnvironmentBrightness()
      // Gradually compress high gains on the brighter sky. Preserve black and the neutral setting.
      const fill =
        outdoor && requested > 1 ? 1 + Math.log(requested) * (1 - 0.5 * outdoor.day) : requested
      const skyShare = outdoor?.skyShare ?? 0

      // Atmosphere directions are stable mutable vectors. Keep both light
      // resources mounted and move them imperatively so time/angle changes never
      // rebuild materials or shadow resources.
      if (atmosphere && outdoor) {
        for (let index = 0; index < 2; index++) {
          const light = lightRefs.current[index]
          if (!light) continue
          const direction = index === 0 ? outdoor.keyDirection : atmosphere.moonDirection
          light.position.copy(direction).multiplyScalar(100)
          light.target.position.set(0, 0, 0)
          light.target.updateMatrixWorld()
        }
      }

      // Fit the single key-light shadow frustum to the BUILDING geometry rather
      // than the camera. The source controls its direction; only its distance and
      // frustum extents are derived here.
      // This shadow map is world-aligned. A camera-only orbit/pan/zoom does
      // not change it. Periodic refresh still picks up late assets and edits.
      let reuse = false
      const sun = lightRefs.current[0]
      if (sun) {
        const now = state.clock.elapsedTime
        const cached = cachedScene.current
        const graph = useScene.getState().nodes
        const items = useInteractive.getState()
        const stable =
          cached.nodes === graph &&
          cached.geometry === viewer.geometryRevision &&
          cached.registry === sceneRegistry.revision &&
          cached.items === items &&
          !useLiveTransforms.getState().transforms.size
        cached.nodes = graph
        cached.geometry = viewer.geometryRevision
        cached.registry = sceneRegistry.revision
        cached.items = items
        const sample =
          deterministic && pausedViewports.has(state.scene) ? getScenePlaybackTime() : null
        const sameSample = sample !== null && shadowSample.current === sample
        shadowSample.current = sample
        reuse =
          shadows &&
          (!deterministic || sameSample) &&
          stable &&
          (!outdoor || outdoor.keyDirection.distanceToSquared(cachedDirection.current) < 1e-8) &&
          !viewer.inputDragging &&
          !!sun.shadow.map &&
          now >= lastShadowDraw.current &&
          now - lastShadowDraw.current < (viewer.cameraDragging ? 0.25 : 1)
        // Keep the shadow binding alive. Toggling renderer.shadowMap.enabled invalidates
        // every receiving material, while toggling castShadow destroys the texture.
        if (sample !== null && shadows) {
          playbackShadows.set(state.scene, sun.shadow)
          sun.shadow.autoUpdate = false
          if (!reuse) sun.shadow.needsUpdate = true
        } else {
          playbackShadows.delete(state.scene)
          sun.shadow.autoUpdate = shadows && !reuse
        }
        if (!shadows) {
          sun.shadow.needsUpdate = false
          lastShadowDraw.current = -Infinity
          lastBoundsTime.current = -Infinity
        } else if (!reuse) {
          lastShadowDraw.current = now
          if (outdoor) cachedDirection.current.copy(outdoor.keyDirection)
        }
      }
      if (shadows) {
        const now = state.clock.elapsedTime
        if ((deterministic && !reuse) || now - lastBoundsTime.current >= BOUNDS_REFRESH_INTERVAL) {
          lastBoundsTime.current = now
          const box = boundsBox.current.makeEmpty()
          // Each root already includes descendant items.
          const roots = new Set<THREE.Object3D>()
          for (const [id, obj] of sceneRegistry.nodes) {
            if (!SHADOW_EXCLUDED_TYPES.some((type) => sceneRegistry.byType[type]!.has(id)))
              roots.add(obj)
          }
          for (const obj of roots) {
            let parent = obj.parent
            while (parent && !roots.has(parent)) parent = parent.parent
            if (parent) continue
            if (deterministic) shadowBounds.expand(box, obj)
            else box.expandByObject(obj)
          }
          box.getBoundingSphere(boundsSphere.current)
          const center = boundsSphere.current.center
          const radius = boundsSphere.current.radius
          const finiteBounds =
            !box.isEmpty() &&
            Number.isFinite(center.x) &&
            Number.isFinite(center.y) &&
            Number.isFinite(center.z) &&
            Number.isFinite(radius)
          if (finiteBounds) {
            shadowFocus.current.copy(center)
            shadowRadius.current = radius
          } else {
            shadowFocus.current.set(0, 0, 0)
            shadowRadius.current = SHADOW_FALLBACK_RADIUS
          }
        }

        const light = lightRefs.current[0]
        const themeKey = theme.lights[0]
        const castsShadow = atmosphere ? true : Boolean(themeKey?.castShadow)
        if (light && castsShadow) {
          const focus = shadowFocus.current
          const size = shadowRadius.current * SHADOW_MARGIN_SCALE + SHADOW_MARGIN
          const distance = size + SHADOW_BACKOFF
          const near = SHADOW_BACKOFF
          const far = distance + size
          if (outdoor) {
            shadowDir.current.copy(outdoor.keyDirection)
          } else if (themeKey) {
            shadowDir.current.set(...themeKey.position)
          } else {
            shadowDir.current.set(0, 1, 0)
          }
          if (shadowDir.current.lengthSq() === 0) shadowDir.current.set(0, 1, 0)
          if (!atmosphere && timed && !deterministic && animatedSun.current.lengthSq() > 0) {
            animatedSun.current.lerp(shadowDir.current, dt)
          } else animatedSun.current.copy(shadowDir.current)
          shadowDir.current.copy(animatedSun.current).normalize().multiplyScalar(distance)
          light.position.copy(focus).add(shadowDir.current)
          light.target.position.copy(focus)
          light.target.updateMatrixWorld()

          const cam = light.shadow?.camera as THREE.OrthographicCamera | undefined
          if (cam) {
            cam.layers.enable(SHADOW_ONLY_LAYER)
            cam.left = -size
            cam.right = size
            cam.top = size
            cam.bottom = -size
            cam.near = near
            cam.far = far
            cam.updateProjectionMatrix()
            if (SHADOW_CAMERA_DEBUG) {
              let helper = shadowHelpers.current[0]
              if (!helper) {
                helper = new THREE.CameraHelper(cam)
                shadowHelpers.current[0] = helper
                state.scene.add(helper)
              }
              helper.update()
            }
          }
        }
      }

      for (const index of lightSlots) {
        const light = lightRefs.current[index]
        if (!light) continue
        const config = theme.lights[index]
        const intensity = atmosphere
          ? index === 0
            ? atmosphere.sunIntensity
            : atmosphere.moonIntensity
          : (config?.intensity ?? 0)
        const color = atmosphere
          ? index === 0
            ? atmosphere.sunColor
            : atmosphere.moonColor
          : config?.color

        if (index === 0 && outdoor && skyShare > 0) {
          // Preserve open-ground irradiance when moving energy from the sky
          // to a directional light (Lambert cosine / pi).
          light.intensity = (Math.PI * fill * skyShare) / outdoor.keyDirection.y
          light.color.copy(outdoor.sky)
        } else if (deterministic || atmosphere || !initialized.current) {
          light.intensity = intensity
          if (color) light.color.set(color)
        } else {
          light.intensity = THREE.MathUtils.lerp(light.intensity, intensity, dt)
          let target = lightTargets.current[index]
          if (!target) {
            target = new THREE.Color()
            lightTargets.current[index] = target
          }
          if (color) target.set(color)
          light.color.lerp(target, dt)
        }

        if (index === 0 && light.shadow?.intensity !== undefined) {
          // Wider PCF sampling crosses the receiver plane at dusk, leaving stripes.
          light.shadow.radius = skyShare > 0 ? 1 : 2
          const shadowIntensity = skyShare > 0 || intensity > 1 ? MAX_SHADOW_INTENSITY : intensity
          keyShadowStrength.current =
            deterministic || atmosphere || !initialized.current
              ? shadowIntensity
              : THREE.MathUtils.lerp(keyShadowStrength.current, shadowIntensity, dt)
          light.shadow.intensity = shadows ? keyShadowStrength.current : 0
        }
      }

      // Three divides diffuse irradiance by pi. Oak35's sky is already a
      // diffuse response. Split the ground bounce between ambient and hemi.
      const hemiIntensity = (outdoor ? Math.PI : (theme.hemi?.intensity ?? 0)) * fill
      const hemiSky = outdoor?.sky ?? theme.hemi?.sky
      const hemiGround = outdoor?.ground ?? theme.hemi?.ground
      if (hemiRef.current && hemiSky && hemiGround) {
        if (deterministic || atmosphere || !initialized.current) {
          hemiRef.current.intensity = hemiIntensity
          hemiRef.current.color.set(hemiSky)
          hemiRef.current.groundColor.set(hemiGround)
          if (outdoor) {
            hemiRef.current.color
              .multiplyScalar(1 - skyShare)
              .add(targets.hemiGround.copy(outdoor.ground).multiplyScalar(-0.72))
            hemiRef.current.groundColor.multiplyScalar(0.28)
          }
        } else {
          hemiRef.current.intensity = THREE.MathUtils.lerp(
            hemiRef.current.intensity,
            hemiIntensity,
            dt,
          )
          targets.hemiSky.set(hemiSky)
          hemiRef.current.color.lerp(targets.hemiSky, dt)
          targets.hemiGround.set(hemiGround)
          hemiRef.current.groundColor.lerp(targets.hemiGround, dt)
        }
      }

      if (ambientRef.current) {
        const ambientIntensity = (outdoor ? Math.PI * 0.72 : theme.ambient.intensity) * fill
        const ambientColor = outdoor?.ground ?? theme.ambient.color
        if (deterministic || atmosphere || !initialized.current) {
          ambientRef.current.intensity = ambientIntensity
          ambientRef.current.color.set(ambientColor)
        } else {
          ambientRef.current.intensity = THREE.MathUtils.lerp(
            ambientRef.current.intensity,
            ambientIntensity,
            dt,
          )
          targets.ambColor.set(ambientColor)
          ambientRef.current.color.lerp(targets.ambColor, dt)
        }
      }

      initialized.current = true
    },
    [atmosphere, lightSlots, sampleOutdoor, shadowBounds, shadows, targets, theme],
  )

  useEffect(() => registerScenePlaybackSampler(() => update(get(), 0, true), -10), [get, update])
  useFrame((state, delta) => {
    if (getScenePlaybackTime() === null) update(state, delta)
  }, -1)

  const keyCastsShadow =
    !SHADOWS_DISABLED && (atmosphere ? true : Boolean(theme.lights[0]?.castShadow))

  return (
    <>
      <SceneLighting />
      {lightSlots.map((index) => {
        const themeLight = theme.lights[index]
        const direction =
          atmosphere && index === 0
            ? atmosphere.sunDirection
            : atmosphere && index === 1
              ? atmosphere.moonDirection
              : null
        return (
          <directionalLight
            castShadow={index === 0 && keyCastsShadow}
            key={index}
            position={
              direction
                ? [direction.x * 100, direction.y * 100, direction.z * 100]
                : (themeLight?.position ?? [0, 1, 0])
            }
            ref={(light) => {
              lightRefs.current[index] = light
            }}
            shadow-bias={SHADOW_DEPTH_BIAS}
            shadow-mapSize={[1024, 1024]}
            shadow-normalBias={SHADOW_NORMAL_BIAS}
          >
            {index === 0 && keyCastsShadow ? (
              <orthographicCamera
                attach="shadow-camera"
                bottom={-shadowCameraSize}
                far={400}
                left={-shadowCameraSize}
                near={1}
                ref={shadowCamera}
                right={shadowCameraSize}
                top={shadowCameraSize}
              />
            ) : null}
          </directionalLight>
        )
      })}

      {atmosphere || theme.hemi ? <hemisphereLight ref={hemiRef} /> : null}
      <ambientLight ref={ambientRef} />
    </>
  )
}
