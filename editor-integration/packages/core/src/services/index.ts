export {
  type AlignmentAnchor,
  type AlignmentGuide,
  type AlignmentGuideAxis,
  type AnchorKind,
  type BuildingPose,
  bboxAnchors,
  bboxCornerAnchors,
  type ResolveAlignmentInBuildingResult,
  type ResolveAlignmentInput,
  type ResolveAlignmentResult,
  resolveAlignment,
  resolveAlignmentInBuildingWorld,
} from './alignment'
export {
  collectAlignmentAnchors,
  type FootprintAABB,
  footprintAABB,
  footprintAABBAt,
  footprintAABBFrom,
  movingAlignmentAnchors,
  movingFootprintAnchors,
  nodeAlignmentAnchors,
  polygonAnchors,
  wallSegmentAnchors,
} from './alignment-anchors'
export {
  createDragSession,
  type DragSession,
  type DragSessionInput,
  type DragSessionOptions,
} from './drag-session'
export {
  type AttachError,
  type AttachResult,
  canAttach,
  canHostOnTop,
  clampYToHostTop,
  clearFaceHostItemFields,
  getSurface,
  getTopSurfaceHeight,
  MAX_HOST_DEPTH,
  pickHost,
  type Vec3,
} from './hosting'
export {
  DEFAULT_LEVEL_HEIGHT,
  getCeilingAt,
  getCeilingHeightAt,
  resolveCeilingHeight,
} from './level-height'
export { intersectsPassage, type LevelPassage, levelPassages } from './level-passages'
export {
  type AxisLock,
  applyAxisLock,
  isMovable,
  movePlanToward,
  moveToward,
  resolveMovable,
} from './movement'
export {
  finalizeNodeCopy,
  NODE_COPY_EXTENSION,
  type NodeCopyExtension,
  snapshotNodeForCopy,
} from './node-copy'
export {
  NODE_REFERENCE_PATHS_EXTENSION,
  type NodeReferencePaths,
  remapRegisteredNodeReferences,
} from './node-references'
export {
  deriveNodeUpdatePatches,
  NODE_UPDATE_EXTENSION,
  type NodeUpdateReconciler,
} from './node-update'
export {
  type AlongWallAlignment,
  type AlongWallFeature,
  computeEdgeGaps,
  computeOpeningGuides,
  DEFAULT_OPENING_GUIDE_TOLERANCES,
  detectAlongWallAlignment,
  detectEqualSpacing,
  detectVerticalAlignment,
  type EdgeGap,
  type EqualSpacingRun,
  type OpeningGuideInput,
  type OpeningGuides,
  type OpeningGuideTolerances,
  type OpeningSpan,
  type SillHeadGuide,
  type VerticalAlignment,
  type VerticalFeature,
  type WallExtent,
} from './opening-guides'
export * from './placement-obstacle'
export {
  ATTACHMENT_LIFECYCLE_EXTENSION,
  type AttachmentLifecycle,
  capturePointAttachment,
  isOwnedAttachmentRemoval,
  openingFaceDepth,
  POINT_ATTACHMENT_EXTENSION,
  PointAttachment,
  type PointAttachmentProvider,
  resolvePointAttachment,
  wallAttachmentHeights,
} from './point-attachment'
export {
  capturePointSetAttachment,
  PointSetAttachment,
  resolvePointSetAttachment,
} from './point-set-attachment'
export {
  analyzePortConnectivity,
  type PortConnection,
  type PortConnectivity,
  resolveConnectivityUpdates,
} from './port-connectivity'
export {
  buildRiserDiagram,
  projectIso,
  type RiserDiagram,
  type RiserLine,
  type RiserMarker,
} from './riser-diagram'
export {
  getScenePlaybackTime,
  registerScenePlaybackSampler,
  sampleScenePlayback,
} from './scene-playback'
export { SHELF_BOARD_INSET, shelfBoardDimensions, shelfRowBoardDimensions } from './shelf-board'
export {
  DEFAULT_ANGLE_STEP,
  DEFAULT_GRID_STEP,
  type SnapServices,
  snapAngleToList,
  snapPointAlongAngleRay,
  snapPointToAngle,
  snapPointToGrid,
  snapScalar,
  snapServices,
  snapVec3ToGrid,
  snapWorldXZToBuildingLocal,
} from './snap'
export {
  CEILING_CLAMP_MARGIN,
  findLevelAboveId,
  findLevelBelowId,
  getCeilingClampBound,
  getCoveringSlabUndersideAt,
  getLevelAbove,
  getLevelBelow,
  getLevelElevations,
  getLevelFloorToFloorHeight,
  getStoredLevelHeight,
  getWallPlaneTop,
  type LevelElevation,
} from './storey'
export {
  type DeclaredHostSurface,
  getSurfaceProvider,
  type HostSurface,
  hitDerivedSurfaceProvider,
  itemSurfaceProvider,
  NON_PHYSICAL_HOST_KINDS,
  proceduralItemSurfaceProvider,
  rendersHostedChildren,
  resolveSurfacePlacement,
  type SurfaceContext,
  type SurfaceHit,
  type SurfaceId,
  type SurfacePlacement,
  type SurfaceProvider,
  type SurfaceRegion,
  type SurfaceRejectReason,
  shelfSurfaceProvider,
} from './surface-hosting'
export { surfaceRegionContainsFootprint, surfaceRegionContainsPoint } from './surface-region'
export {
  buildPortComponents,
  collectSystemPorts,
  distributionPointToWorld,
  type SystemSummary,
  summarizeSystemFor,
} from './system-graph'
export {
  type DwvFinding,
  type DwvSeverity,
  validateDwv,
} from './validate-dwv'
