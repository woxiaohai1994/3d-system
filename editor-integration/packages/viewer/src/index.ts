// `NodeRenderer` is the recursive dispatch component used by parent
// renderers (wall renders doors/windows, slab renders hosted items).
// Public so registry-driven kinds can compose children without reaching
// into viewer's internal paths.

export type { SurfaceRole } from '@pascal-app/core'
export { ErrorBoundary } from './components/error-boundary'
// Stage A wrap-exports for the rest of the kinds — `@pascal-app/nodes`
// registers each via `def.renderer` (and `def.system` when present)
// Generic dispatch component used by recursive renderers (e.g. level →
// children, building → children). The per-kind renderers live in
// `@pascal-app/nodes/<kind>/renderer.tsx` and are loaded by the registry
// — no per-kind re-exports needed.
export { NodeRenderer } from './components/renderers/node-renderer'
export { default as Viewer, type ViewerHandle } from './components/viewer'
export {
  type BVHEcctrlApi,
  default as BVHEcctrl,
  type MovementInput,
} from './components/viewer/bvh-ecctrl'
export {
  buildGlbInteractiveItems,
  GlbInteractive,
  type GlbInteractiveItem,
} from './components/viewer/glb-interactive'
export {
  buildGlbReferenceNodes,
  buildGlbReplaceNodes,
} from './components/viewer/glb-reference-nodes'
export {
  type GlbHover,
  type GlbIdentity,
  type GlbLevel,
  GlbScene,
  type GlbWalkthrough,
} from './components/viewer/glb-scene'
export {
  CROUCH_CAPSULE,
  CROUCH_EYE_OFFSET,
  CROUCH_FLOAT_HEIGHT,
  CROUCH_RUN_SPEED,
  CROUCH_WALK_SPEED,
  EYE_LERP_SPEED,
  GlbWalkthroughController,
  STAND_CAPSULE,
  STAND_CLEARANCE,
  STAND_FLOAT_HEIGHT,
  WALKTHROUGH_FOV,
} from './components/viewer/glb-walkthrough-controller'
export type { HoverStyle, HoverStyles } from './components/viewer/post-processing'
export {
  DEFAULT_HOVER_STYLES,
  SSGI_PARAMS,
} from './components/viewer/post-processing'
export {
  SceneAtmosphere,
  type SceneAtmosphereSource,
  useSceneAtmosphere,
} from './components/viewer/scene-atmosphere'
export { SceneEnvironment } from './components/viewer/scene-environment'
export {
  SceneGroundReplacement,
  useSceneGroundReplacement,
} from './components/viewer/scene-ground-replacement'
export {
  isViewerPresentationTextureBorrowed,
  markViewerPresentationTextureBorrowed,
  registerViewerPresentation,
  type ViewerPresentationConfiguration,
  type ViewerPresentationContribution,
  type ViewerPresentationExportContext,
  type ViewerPresentationStaticExport,
  ViewerPresentations,
  viewerPresentationRegistry,
} from './components/viewer/viewer-presentations'
export { useAssetUrl } from './hooks/use-asset-url'
export { useGLTFKTX2 } from './hooks/use-gltf-ktx2'
export { useLibraryMaterialsVersion } from './hooks/use-library-materials-version'
export { useNodeEvents } from './hooks/use-node-events'
export {
  executeSourceRigSceneOperator,
  pollSourceRigOperator,
  type SourceRigScene,
  type SourceRigSceneOperation,
} from './lib/add-camera-rigs-operators'
export { evaluateSourceCameraRig } from './lib/add-camera-rigs-runtime'
export { cameraRigsSource } from './lib/add-camera-rigs-source'
export { ASSETS_CDN_URL, resolveAssetUrl, resolveCdnUrl } from './lib/asset-url'
export { backdropGradient, deepSkyColor, horizonHazeColor } from './lib/backdrop'
export {
  type SceneCameraSourceDisplay,
  type SourceCameraDisplay,
  type SourceCameraDisplayParameters,
  sceneCameraSourceDisplay,
  sourceCameraDisplay,
  sourceCameraDisplayDrawSize,
  sourceCameraObjectWireColors,
} from './lib/blender-camera-display-source'
export {
  type SourcePanoramaParameters,
  type SourcePanoramaRay,
  type SourcePanoramaRayField,
  type SourcePanoramaRayParameters,
  type SourcePanoramaSettings,
  type SourcePanoramaType,
  sourceCameraProjectionTypes,
  sourcePanoramaCameraMatrix,
  sourcePanoramaDefaults,
  sourcePanoramaDirection,
  sourcePanoramaDirectionField,
  sourcePanoramaHashes,
  sourcePanoramaProject,
  sourcePanoramaRay,
  sourcePanoramaRayDefaults,
  sourcePanoramaRayField,
  sourcePanoramaSettings,
  sourcePanoramaTypes,
} from './lib/blender-camera-panorama-source'
export {
  applyBlenderRigResult,
  applySourceRigOperator,
  type BlenderRigResult,
  type BlenderRigWidget,
  blenderRigRequest,
  createSourceCameraRig,
  detachSourceRigAim,
  sourceRigBoneHead,
} from './lib/blender-camera-rig'
export { applyWorldScaleBoxUVs } from './lib/box-uv'
export {
  cameraMotionFrame,
  createCameraMotionEvaluator,
  type MotionTargetResolver,
} from './lib/camera-motion'
export {
  cameraRigParentMatrix,
  moveCameraRig,
  resolveCameraRigTarget,
  sceneCameraRigPose,
  solveCameraRig,
} from './lib/camera-rig'
// CSG primitives — used by chimney's roof-trim and other kinds whose
// geometry subtracts pieces against their host. Lives in viewer
// because three-bvh-csg / three-mesh-bvh are viewer-only deps.
export {
  ADDITION,
  Brush,
  computeGeometryBoundsTree,
  csgEvaluator,
  csgGeometry,
  csgMaterials,
  INTERSECTION,
  prepareBrushForCSG,
  SUBTRACTION,
} from './lib/csg-utils'
export { disposeObject3DResources } from './lib/dispose-object3d'
export type { EdgeMode } from './lib/edge-style'
export { compositeFilmFrame } from './lib/film-compositor'
export { PERF_OVERLAY_ENABLED } from './lib/gpu-perf'
export {
  computeHeroFraming,
  DEFAULT_FRAMING_EXCLUDED_TYPES,
  type HeroFraming,
  heroCameraPose,
  temporarilyHideNodeTypes,
  unionRegisteredNodeBounds,
} from './lib/hero-pose'
export {
  applyIsolation,
  clearIsolation,
  collectIsolationSubtree,
  isIsolationActive,
  refreshIsolation,
} from './lib/isolation'
export { configureKtx2Support, ensureKtx2Support } from './lib/ktx2-loader'
export { LayerPassIndex } from './lib/layer-pass'
export {
  BATCHED_LAYER,
  GRID_LAYER,
  IN_FRONT_LAYER,
  OVERLAY_LAYER,
  SCENE_LAYER,
  SHADOW_ONLY_LAYER,
  setSurfaceRaycastLayers,
  ZONE_LAYER,
} from './lib/layers'
export {
  applyMaterialPresetToMaterials,
  BLUEPRINT_PALETTE,
  baseMaterial,
  CLAY_PALETTE,
  type ColorPreset,
  clearMaterialCache,
  createDefaultMaterial,
  createMaterial,
  createMaterialFromPresetRef,
  createSurfaceRoleMaterial,
  DEFAULT_CEILING_MATERIAL,
  DEFAULT_DOOR_MATERIAL,
  DEFAULT_ROOF_MATERIAL,
  DEFAULT_SHELF_MATERIAL,
  DEFAULT_SLAB_MATERIAL,
  DEFAULT_STAIR_MATERIAL,
  DEFAULT_WALL_MATERIAL,
  DEFAULT_WINDOW_MATERIAL,
  disposeMaterial,
  glassMaterial,
  MONO_PALETTE,
  PRESET_PALETTES,
  type RenderShading,
  registerMaterialCacheCleanup,
  resolveMaterialRef,
  resolveSlotDefaultMaterial,
  resolveSurfaceColor,
  WHITE_PALETTE,
} from './lib/materials'
export { mergedOutline } from './lib/merged-outline-node'
export { type AttachmentMesh, createMeshPointAttachmentProvider } from './lib/mesh-point-attachment'
export { DEFAULT_MOTION_STEP_HEIGHT, type MotionBlockage } from './lib/ground-motion'
export {
  createObjectMotionEvaluator,
  groundMotionLevel,
  sampleObjectMotion,
} from './lib/object-motion'
export {
  type PanoramaSceneForeground,
  type PanoramaSceneForegroundOptions,
  renderPanoramaSceneForeground,
} from './lib/panorama-scene-foreground'
export {
  createPanoramaSceneSnapshot,
  type PanoramaSceneSnapshot,
  type PanoramaSceneSnapshotOptions,
} from './lib/panorama-scene-snapshot'
export * from './lib/perf-actions'
export { type PerfBatchStats, publishPerfBatchStats } from './lib/perf-panel-store'
export * from './lib/perf-tracks'
export { bindPlaybackTransforms, objectMotionPose } from './lib/playback-transforms'
export { markPureRaycast } from './lib/pointer-events'
export {
  detectRendererCapability,
  initializeGpuRenderer,
  type RendererBackendParameters,
  type RendererCapability,
  type RendererCapabilityCanvas,
  type RendererInitializationResult,
  type RendererPowerPreference,
} from './lib/renderer-capability'
export {
  MAX_ENVIRONMENT_BRIGHTNESS,
  normalizeEnvironmentBrightness,
} from './lib/environment-brightness'
export { rigMatrixPolarComponents } from './lib/rig-matrix'
export { bindScenePlaybackMixer } from './lib/scene-playback-mixer'
export { bindScenePlaybackShaderTime } from './lib/scene-playback-shader'
export {
  getSceneTheme,
  SCENE_THEME_IDS,
  SCENE_THEMES,
  type SceneTheme,
} from './lib/scene-themes'
export {
  type HiddenReason,
  hideFromScene,
  showInScene,
  temporarilyShowShadowOnly,
} from './lib/scene-visibility'
export {
  createSnapshotPipeline,
  SNAPSHOT_MAX_EDGE,
  SNAPSHOT_MIME,
  SNAPSHOT_QUALITY,
  type SnapshotCaptureMode,
  type SnapshotCaptureResult,
  type SnapshotCropRegion,
  type SnapshotPipeline,
  type SnapshotSize,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
} from './lib/snapshot-pipeline'
export {
  createSurfaceProximityQuery,
  createSurfaceQuery,
  getSurfaceBounds,
  type ModelSurfaceHit,
  type ModelSurfaceProximity,
  registerSurfaceSource,
  type SurfaceQueryOptions,
  type SurfaceQueryTarget,
} from './lib/surface-query'
export {
  buildTerrainPerimeterFillGeometry,
  type TerrainPerimeterPoint,
} from './lib/terrain-perimeter-fill'
export {
  getPascalTextureRef,
  type PascalTextureColorSpace,
  type PascalTextureMap,
  type PascalTextureRef,
  stampPascalTextureRef,
  textureMapForSlot,
} from './lib/texture-reference'
export {
  createTransformMotionEvaluator,
  type MotionPathData,
  type TransformKey,
} from './lib/transform-motion'
export { packNormalToRGB, unpackRGBToNormal } from './lib/tsl-compat'
export { registerEmitters, type Emitters } from './systems/item-light/emitters'
export { useItemLightPool } from './store/use-item-light-pool'
export {
  applyCountryUnitDefault,
  default as useViewer,
  type MetricNotation,
  type WallMode,
} from './store/use-viewer'
export { CeilingSystem } from './systems/ceiling/ceiling-system'
export {
  createColumnBoxGeometry,
  createColumnCylinderGeometry,
  createColumnSphereGeometry,
  createColumnTorusGeometry,
} from './systems/column/column-geometry'
export { DoorAnimationSystem } from './systems/door/door-animation-system'
export { buildDoorPreviewMesh, DoorSystem, poseDoorMovingParts } from './systems/door/door-system'
export { ElevatorInteractionSystem } from './systems/elevator/elevator-interaction-system'
// Fence system follows the wall re-export pattern — composed into the
// registry-driven fence definition's `def.system`. Removed in Phase 6
// alongside the legacy fence mount point.
export {
  FenceSystem,
  generateFenceGeometry,
  generateFenceSlotGeometries,
} from './systems/fence/fence-system'
// Generic floor-elevation system. Lifts the rendered mesh of any kind
// whose definition declares `capabilities.floorPlaced` by the slab
// elevation under its footprint. Replaces the per-kind elevation block
// that used to live inside `ItemSystem`.
export { FloorElevationSystem } from './systems/floor-elevation/floor-elevation-system'
export { GuideSystem } from './systems/guide/guide-system'
export { InteractiveSystem } from './systems/interactive/interactive-system'
// Item systems for the registry-driven item definition. ItemSystem
// applies attachTo-driven transforms each frame; ItemLightSystem
// manages item-mounted light sources.
export { ItemSystem } from './systems/item/item-system'
export { ItemLightSystem } from './systems/item-light/item-light-system'
export { LevelSystem } from './systems/level/level-system'
export {
  EXPLODED_GAP,
  getLevelPresentationY,
  snapLevelsToTruePositions,
} from './systems/level/level-utils'
export { getRoofMaterialArray } from './systems/roof/roof-materials'
// Generic roof-segment primitives. Kinds that compose CSG against
// the roof shell (chimney's self-trim, dormer's virtual-segment cut)
// read these through the public surface. No kind-specific helpers
// belong here — those live in `@pascal-app/nodes/<kind>/`.
export {
  clipGeometryBySegmentTrim,
  generateRoofSegmentGeometry,
  getRoofOuterSurfaceFrameAtPoint,
  getRoofSegmentBrushes,
  mapRoofGroupMaterialIndex,
  ROOF_MATERIAL_SLOT_COUNT,
  RoofSystem,
  remapRoofShellFaces,
  roofCsgDummyMats,
  type SurfaceFrame,
} from './systems/roof/roof-system'
export { ScanSystem } from './systems/scan/scan-system'
// Pure slab geometry generator — composed into the registry-driven slab
// definition's `def.geometry` in `@pascal-app/nodes`.
export { generateSlabGeometry } from './systems/slab/slab-system'
export {
  getStairBodyMaterials,
  getStairRailingMaterial,
  getStraightStairSegmentBodyMaterials,
  type StairBodyMaterials,
} from './systems/stair/stair-materials'
export { StairSystem } from './systems/stair/stair-system'
// Pure opening-cutout profile math shared by the wall CSG pipeline and
// roof-wall opening cuts in `@pascal-app/nodes` — keeps shaped holes
// (arch / rounded / frameless opening) identical across both hosts.
export {
  buildOpeningCutoutGeometry,
  getOpeningCutoutBottomPadding,
  hasFlatOpeningCutoutBottom,
} from './systems/wall/opening-cutout-geometry'
export { getUncutWallGeometry } from './systems/wall/wall-cutaway-sections'
export {
  isNodeHiddenByWallCutaway,
  isWallPointCutAway,
  setWallCutawayHidden,
  subscribeWallCutawayChanges,
} from './systems/wall/wall-cutaway-visibility'
export { getWallHideState, WallCutout } from './systems/wall/wall-cutout'
export { getVisibleWallMaterials } from './systems/wall/wall-materials'
// Wall internals re-exported so `@pascal-app/nodes`' registry-driven wall
// definition can compose them into `def.system` without duplicating the
// 800+ lines of CSG / mitering logic during Phase 3. These exports are
// removed in Phase 6 when the legacy mount points are deleted.
export {
  drainRebuiltWalls,
  getPendingWallRebuildCount,
  isWallInitialBuildActive,
  WallSystem,
} from './systems/wall/wall-system'
export {
  poseWindowMovingParts,
  WindowAnimationSystem,
} from './systems/window/window-animation-system'
export { buildWindowPreviewMesh, WindowSystem } from './systems/window/window-system'
export { ZoneSystem } from './systems/zone/zone-system'
