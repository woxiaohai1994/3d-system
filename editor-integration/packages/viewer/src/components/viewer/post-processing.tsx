import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Color, Layers, Matrix4, type Object3D, Scene } from 'three'
import {
  add,
  Fn,
  If,
  ivec2,
  mix,
  normalWorldGeometry,
  oscSine,
  pass,
  premultiplyAlpha,
  renderOutput,
  screenCoordinate,
  screenSize,
  screenUV,
  textureSize,
  time,
  float as tslFloat,
  uniform,
  vec2,
  vec4,
} from 'three/tsl'
import { RenderPipeline, TimestampQuery, type WebGPURenderer } from 'three/webgpu'
import { contactShading, createAtmosphereComposite } from '../../lib/atmosphere-composite'
import { backdropGradient, deepSkyColor, horizonHazeColor } from '../../lib/backdrop'
import { isNavigating } from '../../lib/camera-activity'
import { DepthMapRenderer } from '../../lib/depth-map'
import { edgeStyleFor } from '../../lib/edge-style'
import { PERF_OVERLAY_ENABLED } from '../../lib/gpu-perf'
import { renderWithInFrontLayer } from '../../lib/in-front-layer'
import { inkedEdges } from '../../lib/ink-edges'
import { refreshIsolation } from '../../lib/isolation'
import { LayerPassIndex, LayerPassNode } from '../../lib/layer-pass'
import {
  GRID_LAYER,
  IN_FRONT_LAYER,
  OVERLAY_LAYER,
  SCENE_LAYER,
  ZONE_LAYER,
} from '../../lib/layers'
import { useLightingDemand } from '../../lib/lighting-demand'
import { mergedOutline } from '../../lib/merged-outline-node'
import { compositePremultiplied } from '../../lib/overlay-composite'
import { recordPerfSample, timeSpan } from '../../lib/perf-tracks'
import { PostProcessingResources } from '../../lib/post-processing-resources'
import { pausedViewports, sameView, sceneOutputs } from '../../lib/scene-output'
import { getSceneTheme } from '../../lib/scene-themes'
import { hasForegroundFocus, renderWithViewFocus } from '../../lib/view-focus'
import useViewer from '../../store/use-viewer'
import { useSceneAtmosphere } from './scene-atmosphere'

// Diagnostic toggles for thermal A/B testing. Add
// `?disable=ao,outline,postFx`
// to the URL (any subset) and reload to skip those passes. Each flag prevents
// allocation + per-frame work for that stage, so device temperature deltas
// across combos isolate which pass is the actual culprit. Picked up once at
// pipeline build; reload after changing the URL.
//   - ao:      skip depth-based contact shading
//   - outline: skip the merged-outline node and its 14 internal RTs
//   - postFx:  bypass the whole RenderPipeline and use renderer.render(scene, camera)
//              directly — isolates raw scene-render cost from any post-FX overhead
//   - draw:    skip the render call entirely — frames still tick (useFrame
//              systems, scene-ready) but no draw is ever submitted. For
//              consumers that only need the built scene graph, never pixels:
//              the headless bake worker renders on SwiftShader (CPU), where
//              per-frame vertex/draw cost dominates the whole capture.
function readPerfDisableFlags() {
  if (typeof window === 'undefined') {
    return {
      ao: false,
      outline: false,
      postFx: false,
    }
  }
  const raw = new URLSearchParams(window.location.search).get('disable') ?? ''
  const set = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  return {
    ao: set.has('ao'),
    outline: set.has('outline'),
    postFx: set.has('postFx'),
  }
}

const PERF_POST_FX_DISABLED =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('disable') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('postFx')

const PERF_DRAW_DISABLED =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('disable') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('draw')

// Stand-in scene for `?disable=draw` frames — cleared, never populated.
const emptyScene = new Scene()

const MAX_PIPELINE_RETRIES = 3
const RETRY_DELAY_MS = 500

export type HoverStyle = {
  visibleColor: number
  hiddenColor: number
  strength: number
  pulse: boolean
}

export type HoverStyles = {
  default: HoverStyle
} & Record<string, HoverStyle>

const DEFAULT_HOVER_STYLE: HoverStyle = {
  visibleColor: 0x00_aa_ff,
  hiddenColor: 0xf3_ff_47,
  strength: 5,
  pulse: true,
}

export const DEFAULT_HOVER_STYLES: HoverStyles = {
  default: DEFAULT_HOVER_STYLE,
}

function sanitizeOutlineObjects(objects: Object3D[]) {
  let nextIndex = 0

  for (const object of objects) {
    if (!(object && typeof object.id === 'number' && object.parent)) {
      continue
    }

    objects[nextIndex] = object
    nextIndex++
  }

  objects.length = nextIndex
}

// Two independent GPU readings per frame, both `?perf`-only:
//  - `gpu-render`: three's WebGPU timestamp queries — the summed GPU duration of
//    the frame's render passes, measured on the device. The only honest "GPU ms".
//  - `gpu-queue`: submit → `onSubmittedWorkDone()` wall time. That covers queue
//    backlog and CPU work that ran before the microtask got to resume, so it is
//    a backpressure signal, not GPU time.
// `resolveTimestampsAsync` returns the previous resolve's value while one is in
// flight, so calling it every frame is safe (and required — the query pool warns
// once it fills).
function recordFrameGpuTiming(renderer: any, submittedAt: number): void {
  const queue = renderer.backend?.device?.queue as
    | { onSubmittedWorkDone?: () => Promise<void> }
    | undefined
  queue?.onSubmittedWorkDone?.().then(() => {
    recordPerfSample('gpu-queue', performance.now() - submittedAt)
  })

  // Off unless the device advertised 'timestamp-query' at init — the backend
  // clears its own flag when the feature is missing, so this is the truth.
  if (renderer.backend?.trackTimestamp !== true) return
  renderer
    .resolveTimestampsAsync?.(TimestampQuery.RENDER)
    ?.then((ms: number | undefined) => {
      if (typeof ms === 'number' && ms > 0) recordPerfSample('gpu-render', ms)
    })
    .catch(() => {
      // Pool disposed mid-flight (pipeline rebuild / unmount) — nothing to report.
    })
}

const PostProcessingPasses = ({
  deferDraw,
  hoverStyles = DEFAULT_HOVER_STYLES,
  disablePostFx = false,
}: {
  deferDraw: React.RefObject<boolean>
  hoverStyles?: HoverStyles
  /** Host-controlled equivalent of `?disable=postFx` — see the Viewer prop. */
  disablePostFx?: boolean
}) => {
  const { gl: renderer, invalidate, scene, camera, size } = useThree()
  const lighting = useMemo(createAtmosphereComposite, [])
  const resourcesRef = useRef<PostProcessingResources | null>(null)
  const depthRenderer = useMemo(() => new DepthMapRenderer(), [])
  useEffect(() => () => depthRenderer.dispose(), [depthRenderer])
  const atmosphere = useSceneAtmosphere()
  const needsLightingFrame = useLightingDemand(scene, camera, atmosphere)
  const directSkyNode = useMemo(
    () => (atmosphere ? atmosphere.skyRadiance(normalWorldGeometry) : null),
    [atmosphere],
  )
  const hasPipelineErrorRef = useRef(false)
  const retryCountRef = useRef(0)
  const rebuildTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Three PassNode follows the drawing buffer each frame. A sidebar resize must not recompile every material.
  const hasViewport = size.width >= 1 && size.height >= 1

  // Background color uniform — updated every frame via lerp, read by the TSL pipeline.
  // Initialised from the current scene theme so there's no flash on first render.
  const initTheme = getSceneTheme(
    useViewer.getState().lightingTheme ?? useViewer.getState().sceneTheme,
  )
  const initBg = initTheme.background
  const bgUniform = useRef(uniform(new Color(initBg)))
  const bgCurrent = useRef(new Color(initBg))
  const bgTarget = useRef(new Color())
  // Zenith colour of the backdrop gradient (falls back to the flat background).
  const initSky = initTheme.backgroundSky ?? initBg
  const bgSkyUniform = useRef(uniform(new Color(initSky)))
  const bgSkyCurrent = useRef(new Color(initSky))
  const bgSkyTarget = useRef(new Color())
  // Horizon haze band + deep zenith (derived — see lib/backdrop.ts).
  const initHaze = horizonHazeColor(initSky, initTheme.appearance)
  const bgHazeUniform = useRef(uniform(new Color(initHaze)))
  const bgHazeCurrent = useRef(new Color(initHaze))
  const bgHazeTarget = useRef(new Color())
  const initSkyDeep = deepSkyColor(initSky)
  const bgSkyDeepUniform = useRef(uniform(new Color(initSkyDeep)))
  const bgSkyDeepCurrent = useRef(new Color(initSkyDeep))
  const bgSkyDeepTarget = useRef(new Color())
  // Scene-camera matrices for the backdrop: the pipeline's fullscreen quad has
  // its own camera, so the sky gradient reconstructs each pixel's world-space
  // view ray from these to find the true horizon (dir.y = 0).
  const camProjInvUniform = useRef(uniform(new Matrix4()))
  const camWorldUniform = useRef(uniform(new Matrix4()))

  const initialInk = edgeStyleFor(initBg, atmosphere?.sunDirection.y)
  const inkColorUniform = useRef(uniform(new Color(initialInk.color)))
  const inkOpacityScaleUniform = useRef(uniform(initialInk.opacityScale))

  const zoneLayers = useMemo(() => {
    const l = new Layers()
    l.enable(ZONE_LAYER)
    l.disable(SCENE_LAYER)
    return l
  }, [])
  // Scene pass renders the main geometry layer plus the grid. The default camera
  // mask also has the overlay layer enabled (custom controls enable it for
  // picking), so without this the gizmos/handles/tool previews land in the
  // depth+normal MRT and get inked / AO'd as if they were geometry. The grid is
  // kept in here (not the overlay pass) so scene geometry depth-occludes it; it's
  // a flat, depth-non-writing plane so the ink never picks it up.
  const sceneOnlyLayers = useMemo(() => {
    const l = new Layers()
    l.set(SCENE_LAYER)
    l.enable(GRID_LAYER)
    return l
  }, [])
  // Editor overlays render in their own pass, composited on top after the ink
  // and outlines so they read as crisp UI rather than scene geometry.
  const overlayLayers = useMemo(() => {
    const l = new Layers()
    l.set(OVERLAY_LAYER)
    return l
  }, [])
  const inFrontLayers = useMemo(() => {
    const l = new Layers()
    l.set(IN_FRONT_LAYER)
    return l
  }, [])
  const hoverHighlightMode = useViewer((s) => s.hoverHighlightMode)
  const hoverVisibleColor = useMemo(() => uniform(new Color(DEFAULT_HOVER_STYLE.visibleColor)), [])
  const hoverHiddenColor = useMemo(() => uniform(new Color(DEFAULT_HOVER_STYLE.hiddenColor)), [])
  const hoverStrength = useMemo(() => uniform(DEFAULT_HOVER_STYLE.strength), [])
  const hoverPulseMix = useMemo(() => uniform(DEFAULT_HOVER_STYLE.pulse ? 0 : 1), [])

  // Subscribe to projectId so the pipeline rebuilds on project switch
  const projectId = useViewer((s) => s.projectId)
  const contactAmount = useRef(uniform(0))
  const depthMode = useViewer((s) => s.depthMode && !s.isExporting)
  const edges = useViewer((s) => s.edges)
  const inkOpacityOverride = useViewer((s) => s.inkOpacity)
  const transparentBackground = useViewer((s) => s.transparentBackground)
  const lastProjectIdRef = useRef(projectId)

  // Bump this to force a pipeline rebuild (used by retry logic)
  const [pipelineVersion, setPipelineVersion] = useState(0)

  const requestPipelineRebuild = useCallback(() => {
    if (rebuildTimeoutRef.current !== null) {
      clearTimeout(rebuildTimeoutRef.current)
      rebuildTimeoutRef.current = null
    }

    setPipelineVersion((v) => v + 1)
  }, [])

  const disposePipeline = useCallback(() => {
    sceneOutputs.get(scene)?.dispose()
    sceneOutputs.delete(scene)
    resourcesRef.current?.dispose()
    resourcesRef.current = null
  }, [scene])

  // Reset retry state when project changes
  useEffect(() => {
    if (lastProjectIdRef.current === projectId) return
    lastProjectIdRef.current = projectId
    retryCountRef.current = 0
    if (rebuildTimeoutRef.current !== null) {
      clearTimeout(rebuildTimeoutRef.current)
      rebuildTimeoutRef.current = null
    }
  }, [projectId])

  useEffect(() => {
    return () => {
      if (rebuildTimeoutRef.current !== null) {
        clearTimeout(rebuildTimeoutRef.current)
        rebuildTimeoutRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    const style = hoverStyles[hoverHighlightMode] ?? hoverStyles.default
    hoverVisibleColor.value.setHex(style.visibleColor)
    hoverHiddenColor.value.setHex(style.hiddenColor)
    hoverStrength.value = style.strength
    hoverPulseMix.value = style.pulse ? 0 : 1
    invalidate()
  }, [
    hoverHiddenColor,
    hoverHighlightMode,
    hoverPulseMix,
    hoverStrength,
    hoverStyles,
    hoverVisibleColor,
    invalidate,
  ])

  // Build / rebuild the post-processing pipeline
  useEffect(() => {
    if (!(renderer && scene && camera)) {
      console.warn('[viewer/post-processing] Skipping pipeline build — missing dependency.', {
        hasRenderer: !!renderer,
        hasScene: !!scene,
        hasCamera: !!camera,
      })
      return
    }

    if (!hasViewport) {
      hasPipelineErrorRef.current = false
      disposePipeline()
      return
    }

    const perfDisable = readPerfDisableFlags()

    // postFx off (host prop or ?disable=postFx): never allocate the pipeline —
    // useFrame's null-pipeline branch direct-renders. Before this check the
    // URL flag only skipped the pipeline at render time; the build still
    // allocated every pass.
    if (disablePostFx || perfDisable.postFx) {
      hasPipelineErrorRef.current = false
      disposePipeline()
      return
    }
    const outlineEnabled = !perfDisable.outline
    console.log('[viewer/post-processing] Building pipeline', {
      version: pipelineVersion,
      outline: outlineEnabled,
      perfDisable,
      projectId,
      transparentBackground,
      rendererCtor: (renderer as any).constructor?.name,
      width: renderer.domElement.width,
      height: renderer.domElement.height,
    })

    hasPipelineErrorRef.current = false

    // When the browser falls back to WebGL2 (no
    // `navigator.gpu`, or the device couldn't be created), building the
    // pipeline either throws silently or produces a broken output where
    // the scene renders for a few frames and then goes black as the retry
    // loop fights the direct-render fallback path. Short-circuit here so
    // `useFrame` uses the direct `renderer.render(scene, camera)` path
    // exclusively and never attempts the TSL pipeline.
    const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator
    if (!hasWebGPU) {
      hasPipelineErrorRef.current = true
      resourcesRef.current = null
      return
    }

    // Clear outliner arrays synchronously to prevent stale Object3D refs
    // from the previous project leaking into the new pipeline's outline passes.
    const outliner = useViewer.getState().outliner
    sanitizeOutlineObjects(outliner.selectedObjects)
    sanitizeOutlineObjects(outliner.hoveredObjects)
    outliner.selectedObjects.length = 0
    outliner.hoveredObjects.length = 0

    const resources = new PostProcessingResources()
    resourcesRef.current = resources
    try {
      const layerIndex = new LayerPassIndex(scene, [
        ZONE_LAYER,
        OVERLAY_LAYER,
        IN_FRONT_LAYER,
        GRID_LAYER,
      ])
      resources.layerIndex = layerIndex
      const scenePass = pass(scene, camera)
      resources.passes.push(scenePass)
      scenePass.setLayers(sceneOnlyLayers)
      const zonePass = new LayerPassNode(layerIndex, camera, ZONE_LAYER, scenePass)
      resources.passes.push(zonePass)
      zonePass.setLayers(zoneLayers)
      // Editor overlays (gizmos, move handles, tool previews, grid) on their own
      // layer, kept out of the depth/normal MRT above so the ink + contact shading ignore
      // them, then composited on top of the final image below.
      const overlayPass = new LayerPassNode(layerIndex, camera, OVERLAY_LAYER, scenePass)
      resources.passes.push(overlayPass)
      overlayPass.setLayers(overlayLayers)
      const overlayColor = overlayPass.getTextureNode('output')
      const inFrontPass = new LayerPassNode(layerIndex, camera, IN_FRONT_LAYER, scenePass)
      resources.passes.push(inFrontPass)
      inFrontPass.setLayers(inFrontLayers)
      const overlays = compositePremultiplied(inFrontPass.getTextureNode('output'), overlayColor)

      // Edited and clean views use one scene transform. Only the edited view
      // includes zone fills, selection outlines and interaction layers.
      const attachments = lighting.attach(scenePass)
      resources.glow = attachments.glow
      const outlineNode = outlineEnabled
        ? mergedOutline(scene, camera, {
            sceneDepthNode: scenePass.getTextureNode('depth'),
            primaryObjects: outliner.selectedObjects,
            secondaryObjects: outliner.hoveredObjects,
            primaryEdgeThickness: uniform(1),
            secondaryEdgeThickness: uniform(1.5),
          })
        : null
      resources.outline = outlineNode
      const buildComposite = (
        source: typeof scenePass,
        { glow, normal: scenePassNormal }: typeof attachments,
        projection: typeof camProjInvUniform.current,
        world: typeof camWorldUniform.current,
        interactive: boolean,
        color = source,
      ) => {
        const scenePassColor = color.getTextureNode('output')
        const scenePassDepth = source.getTextureNode('depth')
        // Background detection via alpha: renderer clears with alpha=0 (setClearAlpha(0) in useFrame),
        // so background pixels have scenePassColor.a=0 while geometry pixels have output.a=1.
        // WebGPU only applies clearColorValue to MRT attachment 0 (output), so scenePassColor.a
        // is the reliable geometry mask — no normals, no flicker.
        const hasGeometry = scenePassColor.a
        const contentAlpha = interactive ? hasGeometry.max(zonePass.a) : hasGeometry

        const surface = perfDisable.ao
          ? scenePassColor.rgb
          : mix(
              scenePassColor.rgb,
              contactShading(scenePassDepth, scenePassColor.rgb),
              contactAmount.current,
            )
        let sceneColor = vec4(
          interactive ? add(surface, zonePass.rgb) : surface,
          contentAlpha,
        ) as unknown as ReturnType<typeof vec4>

        // Screen-space ink outline (SketchUp look) — depth/normal edge detection
        // over the composited scene. Topology-agnostic, so it handles CSG-cut
        // walls cleanly. Applied before the selection outline + background mix.

        sceneColor = vec4(
          inkedEdges({
            sceneRgb: sceneColor.rgb,
            depthTex: scenePassDepth,
            normalTex: scenePassNormal,
            inkColor: inkColorUniform.current,
            radius: 1,
            opacity: inkOpacityScaleUniform.current,
          }),
          sceneColor.a,
        )

        sceneColor = vec4(lighting.surface(sceneColor.rgb), sceneColor.a)

        let compositeWithOutlines = sceneColor
        let visualAlpha = contentAlpha
        if (interactive && outlineNode) {
          // Selected: white visible, yellow hidden
          const selectedVisibleColor = uniform(new Color(0xff_ff_ff))
          const selectedHiddenColor = uniform(new Color(0xf3_ff_47))
          const selectedStrength = uniform(3)
          const selectedOutline = outlineNode.primaryVisibleEdge
            .mul(selectedVisibleColor)
            .add(outlineNode.primaryHiddenEdge.mul(selectedHiddenColor))
            .mul(selectedStrength)

          // Hovered: blue visible, yellow hidden, pulsing
          const pulsePeriod = uniform(3)
          const oscillating = oscSine(time.div(pulsePeriod).mul(2)).mul(0.5).add(0.5)
          const osc = mix(oscillating, tslFloat(1), hoverPulseMix)
          const hoverOutline = outlineNode.secondaryVisibleEdge
            .mul(hoverVisibleColor)
            .add(outlineNode.secondaryHiddenEdge.mul(hoverHiddenColor))
            .mul(hoverStrength)
            .mul(osc)

          const outlineAlpha = outlineNode.primaryVisibleEdge
            .max(outlineNode.primaryHiddenEdge)
            .max(outlineNode.secondaryVisibleEdge)
            .max(outlineNode.secondaryHiddenEdge)
          visualAlpha = visualAlpha.max(outlineAlpha)
          compositeWithOutlines = vec4(
            add(sceneColor.rgb, selectedOutline.add(hoverOutline)),
            sceneColor.a,
          )
        }

        // Backdrop: world-space view ray per pixel → background / horizon haze /
        // sky gradient (shared formula in lib/backdrop.ts). The horizon disc
        // dissolves into the same formula, so backdrop and ground meet
        // seamlessly exactly where the disc vanishes.
        const ndc = vec4(
          screenUV.x.mul(2).sub(1),
          tslFloat(1).sub(screenUV.y).mul(2).sub(1),
          1,
          1,
        ) as any
        const viewRay = (projection as any).mul(ndc)
        const worldDir = (world as any).mul(vec4(viewRay.xyz, 0)).xyz.normalize()
        let bgGradient = atmosphere
          ? atmosphere.skyRadiance(worldDir)
          : backdropGradient({
              dirY: worldDir.y,
              background: bgUniform.current,
              haze: bgHazeUniform.current,
              sky: bgSkyUniform.current,
              skyDeep: bgSkyDeepUniform.current,
            })
        bgGradient = lighting.sky(bgGradient, worldDir)
        const foreground = compositeWithOutlines.rgb
        const background = bgGradient
        const gpu = (renderer as unknown as WebGPURenderer).backend as { isWebGPUBackend?: boolean }
        const composite = () => mix(background, foreground, contentAlpha)
        // Sky noise and the solar disc use implicit derivatives. All lanes of a
        // 2x2 derivative quad must evaluate them together, including at edges.
        let composited =
          !interactive && color === source && gpu.isWebGPUBackend && atmosphere
            ? Fn(() => {
                const result = foreground.toVar()
                const base = ivec2(screenCoordinate.div(2).floor().mul(2))
                const size = vec2(textureSize(scenePassColor) as unknown as typeof screenSize)
                const sky = (x: number, y: number) =>
                  scenePassColor.load(base.add(ivec2(x, y))).a.notEqual(1)
                const needsSky = size.x
                  .notEqual(screenSize.x)
                  .or(size.y.notEqual(screenSize.y))
                  .or(sky(0, 0))
                  .or(sky(0, 1))
                  .or(sky(1, 0))
                  .or(sky(1, 1))
                If(needsSky, () => {
                  result.assign(composite())
                })
                return result
              })()
            : composite()
        const halo = lighting.halo(glow)
        composited = composited.add(halo)
        compositeWithOutlines = vec4(compositeWithOutlines.rgb.add(halo), sceneColor.a)
        const image = transparentBackground
          ? vec4(compositeWithOutlines.rgb.mul(visualAlpha), visualAlpha)
          : vec4(composited, tslFloat(1))
        const composed = interactive ? compositePremultiplied(overlays, image) : image
        const pipeline = new RenderPipeline(renderer as unknown as WebGPURenderer)
        pipeline.outputColorTransform = !transparentBackground
        pipeline.outputNode = transparentBackground
          ? premultiplyAlpha(
              renderOutput(vec4(composed.rgb.div(composed.a.max(0.00001)), composed.a)),
            )
          : composed
        return pipeline
      }
      const viewportComposite = (interactive: boolean) =>
        buildComposite(
          scenePass,
          attachments,
          camProjInvUniform.current,
          camWorldUniform.current,
          interactive,
        )
      resources.pipeline = viewportComposite(true)
      let clean: RenderPipeline | undefined
      const grid: Object3D[] = []
      sceneOutputs.set(scene, {
        frame: -1,
        shared(other) {
          if (
            !sameView(camera, other) ||
            hasForegroundFocus(scene, camera) ||
            layerIndex.prepare(GRID_LAYER, grid).drawable
          )
            return null
          // PassNode and both glow nodes update once per Three frame. Reading them
          // again here only draws the clean composite, without editor layers.
          clean ??= viewportComposite(false)
          return clean
        },
        create(source, aperture) {
          const inputs = lighting.attach(source)
          const projection = uniform(new Matrix4())
          const world = uniform(new Matrix4())
          const pipeline = buildComposite(source, inputs, projection, world, false, aperture)
          return {
            render() {
              projection.value.copy(source.camera.projectionMatrixInverse)
              world.value.copy(source.camera.matrixWorld)
              pipeline.render()
            },
            dispose() {
              pipeline.dispose()
              inputs.glow.dispose()
            },
          }
        },
        dispose: () => clean?.dispose(),
      })
      retryCountRef.current = 0
    } catch (error) {
      hasPipelineErrorRef.current = true
      console.error(
        '[viewer/post-processing] Failed to set up post-processing pipeline. Rendering without post FX.',
        {
          version: pipelineVersion,
          rendererCtor: (renderer as any).constructor?.name,
        },
        error,
      )
      disposePipeline()
    }

    return disposePipeline
  }, [
    // NOTE: hoverHighlightMode intentionally excluded — the hover style is
    // pushed to uniforms in a separate effect, so a hover must NOT rebuild the
    // whole pipeline. The uniform refs below are stable (useMemo), so they
    // never trigger a rebuild either.
    atmosphere,
    camera,
    disablePostFx,
    disposePipeline,
    lighting,
    hoverHiddenColor,
    hoverPulseMix,
    hoverStrength,
    hoverVisibleColor,
    pipelineVersion,
    projectId,
    renderer,
    scene,
    transparentBackground,
    hasViewport,
    zoneLayers,
    sceneOnlyLayers,
    overlayLayers,
    inFrontLayers,
  ])

  // Draw after scene systems (2–6) and injected camera/presentation updates (7–10),
  // otherwise animated objects are rendered against the previous camera pose.
  useFrame(({ controls }, delta) => {
    if (size.width < 1 || size.height < 1) {
      return
    }

    // `?disable=draw`: nothing downstream wants pixels — render an EMPTY scene
    // instead of the real one. This is the only render call (positive-priority
    // useFrame subscribers already disable R3F's automatic render), so the real
    // scene is never drawn: per-frame vertex/draw cost drops to a single 64×64
    // clear, which is what makes headless bakes viable on SwiftShader (CPU).
    // Rendering nothing at all is NOT an option — with zero submitted frames
    // Chromium's no-damage scheduler throttles rAF to 1Hz (measured), stalling
    // the useFrame systems the bake still needs.
    if (PERF_DRAW_DISABLED) {
      try {
        ;(renderer as any).render(emptyScene, camera)
      } catch {
        // A failed empty draw changes nothing — systems keep ticking.
      }
      return
    }

    if (deferDraw.current) return
    if (depthMode) {
      const restoreIsolation = refreshIsolation(scene)
      try {
        depthRenderer.render(
          renderer as unknown as WebGPURenderer,
          scene,
          camera,
          useViewer.getState().depthRange,
        )
      } finally {
        restoreIsolation()
      }
      return
    }

    if (!needsLightingFrame()) return

    // Animate background colour toward the current scene theme target (same lerp as AnimatedBackground)
    const bgTheme = getSceneTheme(
      useViewer.getState().lightingTheme ?? useViewer.getState().sceneTheme,
    )
    const skyMix = useViewer.getState().lightingTheme
      ? 1 - Math.exp(-Math.min(delta, 0.07) * 2.65)
      : Math.min(delta, 0.1) * 4
    bgTarget.current.set(bgTheme.background)
    bgCurrent.current.lerp(bgTarget.current, skyMix)
    bgUniform.current.value.copy(bgCurrent.current)
    bgSkyTarget.current.set(bgTheme.backgroundSky ?? bgTheme.background)
    bgSkyCurrent.current.lerp(bgSkyTarget.current, skyMix)
    bgSkyUniform.current.value.copy(bgSkyCurrent.current)
    bgHazeTarget.current.set(
      horizonHazeColor(bgTheme.backgroundSky ?? bgTheme.background, bgTheme.appearance),
    )
    bgHazeCurrent.current.lerp(bgHazeTarget.current, skyMix)
    bgHazeUniform.current.value.copy(bgHazeCurrent.current)
    bgSkyDeepTarget.current.set(deepSkyColor(bgTheme.backgroundSky ?? bgTheme.background))
    bgSkyDeepCurrent.current.lerp(bgSkyDeepTarget.current, skyMix)
    bgSkyDeepUniform.current.value.copy(bgSkyDeepCurrent.current)
    // The renderer updates the camera later, inside render(). World-space
    // reprojection must see the same pose when a drag starts between frames.
    camera.updateMatrixWorld()
    camProjInvUniform.current.value.copy(camera.projectionMatrixInverse)
    camWorldUniform.current.value.copy(camera.matrixWorld)
    const ink = edgeStyleFor(`#${bgCurrent.current.getHexString()}`, atmosphere?.sunDirection.y)
    inkColorUniform.current.value.set(ink.color)
    const opacity = edges === 'off' ? 0 : (inkOpacityOverride ?? (edges === 'strong' ? 1 : 0.5))
    inkOpacityScaleUniform.current.value = ink.opacityScale * opacity

    const outliner = useViewer.getState().outliner
    const restoreAtmosphere = refreshIsolation(scene)
    sanitizeOutlineObjects(outliner.selectedObjects)
    sanitizeOutlineObjects(outliner.hoveredObjects)

    const resources = resourcesRef.current
    lighting.update(atmosphere, useViewer.getState().sceneTheme)
    contactAmount.current.value = useViewer.getState().shading === 'rendered' ? 1 : 0
    if (pausedViewports.has(scene)) {
      restoreAtmosphere()
      return
    }
    const pipeline = resources?.pipeline
    if (disablePostFx || PERF_POST_FX_DISABLED || hasPipelineErrorRef.current || !pipeline) {
      const previousBackgroundNode = scene.backgroundNode
      if (directSkyNode && !transparentBackground) scene.backgroundNode = directSkyNode
      try {
        const clearAlpha = transparentBackground ? 0 : 1
        if ((renderer as any).setClearColor) {
          ;(renderer as any).setClearColor(bgCurrent.current, clearAlpha)
        } else if ((renderer as any).setClearAlpha) {
          ;(renderer as any).setClearAlpha(clearAlpha)
        }
        const submittedAt = PERF_OVERLAY_ENABLED ? performance.now() : 0
        timeSpan('render-encode', () => {
          renderWithViewFocus(
            scene,
            camera,
            () => renderWithInFrontLayer(renderer as unknown as WebGPURenderer, scene, camera),
            invalidate,
          )
        })
        if (PERF_OVERLAY_ENABLED) recordFrameGpuTiming(renderer, submittedAt)
      } catch (fallbackError) {
        console.error('[viewer/post-processing] Fallback render failed.', fallbackError)
      } finally {
        scene.backgroundNode = previousBackgroundNode
        restoreAtmosphere()
      }
      return
    }

    try {
      // Only lower the internal scene passes while orbiting. Leave the canvas,
      // UI and export resolution intact and restore detail as soon as input ends.
      const viewer = useViewer.getState()
      const orbit =
        !viewer.isExporting &&
        viewer.renderContext === 'editor' &&
        isNavigating(viewer.cameraDragging, controls) &&
        hasForegroundFocus(scene, camera)
      const scale = orbit
        ? Math.min(
            1,
            Math.max(0.8, Math.sqrt(1_000_000 / (size.width * size.height))) /
              renderer.getPixelRatio(),
          )
        : 1
      for (const layer of resources.passes)
        layer.setResolutionScale(scale)
        // Clear alpha=0 so background pixels in the output MRT attachment (index 0) get a=0,
        // making scenePassColor.a a reliable geometry mask (geometry pixels write a=1 via output node).
      ;(renderer as any).setClearAlpha(0)
      const submittedAt = PERF_OVERLAY_ENABLED ? performance.now() : 0
      timeSpan('render-encode', () => {
        renderWithViewFocus(scene, camera, () => pipeline.render(), invalidate)
        const output = sceneOutputs.get(scene)
        if (output) output.frame = (renderer as unknown as WebGPURenderer).info.frame
      })
      if (PERF_OVERLAY_ENABLED) recordFrameGpuTiming(renderer, submittedAt)
    } catch (error) {
      hasPipelineErrorRef.current = true
      // A failed MRT pass may leave its target bound; clear it before the fallback render.
      ;(renderer as any).setRenderTarget?.(null)
      console.error('[viewer/post-processing] Render pass failed.', {
        retryCount: retryCountRef.current,
        rendererCtor: (renderer as any).constructor?.name,
        error,
      })
      disposePipeline()

      if (retryCountRef.current < MAX_PIPELINE_RETRIES) {
        // Auto-retry: schedule a pipeline rebuild if we haven't exceeded the retry limit
        retryCountRef.current++
        if (rebuildTimeoutRef.current !== null) {
          clearTimeout(rebuildTimeoutRef.current)
        }
        rebuildTimeoutRef.current = setTimeout(requestPipelineRebuild, RETRY_DELAY_MS)
      } else {
        console.error(
          '[viewer/post-processing] Retries exhausted. Rendering without post FX for this session.',
        )
      }
    } finally {
      restoreAtmosphere()
    }
  }, 100)

  return null
}

export default PostProcessingPasses
