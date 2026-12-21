import type { RoofNode, RoofSegmentNode } from '../schema'
import type { AnyNode, AnyNodeId } from '../schema/types'
import { getLevelElevations } from '../services/storey'

type Scene = Readonly<Record<string, AnyNode>>
type RoofSection = { roof: RoofNode; segment: RoofSegmentNode }
type Resolve = <T extends RoofNode | RoofSegmentNode>(node: T) => T

export function roofOverlapEntry(
  roof: RoofNode,
  segment: RoofSegmentNode,
  nodes: Scene,
): RoofOverlapEntry {
  const supportSegment =
    roof.support?.kind === 'roof' ? nodes[roof.support.roofSegmentId as AnyNodeId] : undefined
  return {
    roofId: String(roof.id),
    segmentId: String(segment.id),
    supportRoofId:
      supportSegment?.type === 'roof-segment' && supportSegment.parentId
        ? String(supportSegment.parentId)
        : undefined,
    supportRoofSegmentId:
      roof.support?.kind === 'roof' ? String(roof.support.roofSegmentId) : undefined,
    roofType: segment.roofType,
    width: segment.width,
    depth: segment.depth,
  }
}

function levelRoofEntries(
  level: AnyNode | undefined,
  nodes: Scene,
  fallback?: RoofNode,
  resolve?: Resolve,
): RoofSection[] {
  const ids = new Set<string>(
    level && 'children' in level && Array.isArray(level.children) ? level.children : [],
  )
  if (fallback) ids.add(fallback.id)
  const entries: RoofSection[] = []
  for (const key of ids) {
    const node = nodes[key]
    if (node?.type !== 'roof') continue
    const roof = resolve ? resolve(node) : node
    for (const child of roof.children ?? []) {
      const segment = nodes[child]
      if (segment?.type === 'roof-segment')
        entries.push({ roof, segment: resolve ? resolve(segment) : segment })
    }
  }
  return entries
}

// Shell construction can opt into the live tool pose. Placement queries
// instead use the exact immutable scene supplied by the caller.
export function collectSiblingRoofEntries(target: RoofNode, nodes: Scene, resolve?: Resolve) {
  return levelRoofEntries(
    target.parentId ? nodes[target.parentId] : undefined,
    nodes,
    target,
    resolve,
  )
}

export type RoofSurfaceEntry = RoofSection & { elevationOffset: number }

// The editor can explode storeys visually. Physical queries use floor heights
// relative to the target level and never mix the local frames of two buildings.
export function collectRoofSurfaces(target: RoofNode, nodes: Scene): RoofSurfaceEntry[] {
  return levelRoofSurfaces(target.parentId, nodes, target)
}

export function levelRoofSurfaces(
  levelId: string | null | undefined,
  nodes: Scene,
  fallback?: RoofNode,
): RoofSurfaceEntry[] {
  const entries: RoofSurfaceEntry[] = []
  const append = (parts: RoofSection[], elevationOffset: number) => {
    for (const { roof, segment } of parts) {
      if (
        roof.visible === false ||
        segment.visible === false ||
        roof.metadata?.isGhostPreview ||
        segment.metadata?.isGhostPreview
      )
        continue
      entries.push({ roof, segment, elevationOffset })
    }
  }
  append(levelRoofEntries(levelId ? nodes[levelId] : undefined, nodes, fallback), 0)
  if (!levelId) return entries
  const elevations = getLevelElevations(nodes as Record<AnyNodeId, AnyNode>)
  const base = elevations.get(levelId)
  if (!base?.buildingId) return entries
  for (const [id, level] of elevations) {
    if (id === levelId || level.buildingId !== base.buildingId) continue
    const floor = nodes[id]
    if (!floor || floor.visible === false || floor.metadata?.isGhostPreview) continue
    append(levelRoofEntries(floor, nodes), level.baseY - base.baseY)
  }
  return entries
}

export type RoofOverlapEntry = {
  roofId: string
  segmentId: string
  supportRoofId?: string
  supportRoofSegmentId?: string
  roofType?: string
  width: number
  depth: number
}

export type RoofPlanBounds = {
  minX: number
  minZ: number
  maxX: number
  maxZ: number
}

export type RoofPlanSegment = {
  position: readonly [number, number, number]
  rotation?: number
  width: number
  depth: number
}

export type RoofPlan = {
  position: readonly [number, number, number]
  rotation?: number
  segments: readonly RoofPlanSegment[]
}

export function compareRoofOverlapIdentity(a: RoofOverlapEntry, b: RoofOverlapEntry): number {
  const roofOrder = a.roofId.localeCompare(b.roofId)
  return roofOrder !== 0 ? roofOrder : a.segmentId.localeCompare(b.segmentId)
}

export function roofOverlapEntryOwns(
  candidate: RoofOverlapEntry,
  current: RoofOverlapEntry,
  epsilon = 1e-6,
): boolean {
  const candidateIsMountedOnCurrent =
    candidate.supportRoofId === current.roofId ||
    candidate.supportRoofSegmentId === current.segmentId
  if (candidateIsMountedOnCurrent) return false

  const currentIsMountedOnCandidate =
    current.supportRoofId === candidate.roofId ||
    current.supportRoofSegmentId === candidate.segmentId
  if (currentIsMountedOnCandidate) return true
  const candidateArea = candidate.width * candidate.depth
  const currentArea = current.width * current.depth
  return (
    candidateArea > currentArea + epsilon ||
    (Math.abs(candidateArea - currentArea) <= epsilon &&
      compareRoofOverlapIdentity(candidate, current) < 0)
  )
}

export function roofPlanOverlapEntryOwns(
  candidate: RoofOverlapEntry,
  current: RoofOverlapEntry,
  epsilon = 1e-6,
): boolean {
  const candidateIsMountedOnCurrent =
    candidate.supportRoofId === current.roofId ||
    candidate.supportRoofSegmentId === current.segmentId
  if (candidateIsMountedOnCurrent) return true

  const currentIsMountedOnCandidate =
    current.supportRoofId === candidate.roofId ||
    current.supportRoofSegmentId === candidate.segmentId
  if (currentIsMountedOnCandidate) return false

  return roofOverlapEntryOwns(candidate, current, epsilon)
}

export function getRoofPlanBounds(roof: RoofPlan): RoofPlanBounds | null {
  if (roof.segments.length === 0) return null
  const roofRotation = roof.rotation ?? 0
  const roofCos = Math.cos(roofRotation)
  const roofSin = Math.sin(roofRotation)
  const bounds: RoofPlanBounds = {
    minX: Number.POSITIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  }

  for (const segment of roof.segments) {
    const segmentRotation = segment.rotation ?? 0
    const segmentCos = Math.cos(segmentRotation)
    const segmentSin = Math.sin(segmentRotation)
    const halfWidth = Math.max(0, segment.width) / 2
    const halfDepth = Math.max(0, segment.depth) / 2
    for (const [x, z] of [
      [-halfWidth, -halfDepth],
      [halfWidth, -halfDepth],
      [halfWidth, halfDepth],
      [-halfWidth, halfDepth],
    ] as const) {
      const roofX = segment.position[0] + x * segmentCos + z * segmentSin
      const roofZ = segment.position[2] - x * segmentSin + z * segmentCos
      const worldX = roof.position[0] + roofX * roofCos + roofZ * roofSin
      const worldZ = roof.position[2] - roofX * roofSin + roofZ * roofCos
      bounds.minX = Math.min(bounds.minX, worldX)
      bounds.minZ = Math.min(bounds.minZ, worldZ)
      bounds.maxX = Math.max(bounds.maxX, worldX)
      bounds.maxZ = Math.max(bounds.maxZ, worldZ)
    }
  }
  return bounds
}

export function roofPlanBoundsOverlap(
  a: RoofPlanBounds,
  b: RoofPlanBounds,
  epsilon = 1e-6,
): boolean {
  return !(
    a.maxX < b.minX - epsilon ||
    b.maxX < a.minX - epsilon ||
    a.maxZ < b.minZ - epsilon ||
    b.maxZ < a.minZ - epsilon
  )
}
