import { z } from 'zod'
import { openingFrameFace, openingFrameSection } from '../lib/opening-profile'
import { nodeLevelFrame } from '../procedural-items/query'
import type { Vec3 } from '../procedural-items/recipe'
import { type Frame, transformPoint } from '../procedural-items/spatial'
import { getRegistryVersion, nodeRegistry } from '../registry/registry'
import type { WallNode } from '../schema/nodes/wall'
import type { AnyNode, AnyNodeId } from '../schema/types'
import { getWallThickness } from '../systems/wall/wall-footprint'
import { resolveWallTop } from '../systems/wall/wall-top'
import { getWallPlaneTop } from './storey'

export const POINT_ATTACHMENT_EXTENSION = 'pascal:point-attachment'
export const PointAttachment = z.object({
  nodeId: z.string().min(1),
  // Encode namespaced identifiers so foreign-node URL validation sees data, not a URI scheme.
  kind: z.string().min(1),
  parameters: z.record(z.string(), z.union([z.number().finite(), z.string(), z.boolean()])),
})
export type PointAttachment = z.infer<typeof PointAttachment>
type Nodes = Readonly<Record<string, AnyNode>>

// Attachments are also evaluated during batch planning and offline export.
// The live grid can still describe a different floor from this snapshot.
export function wallAttachmentHeights(wall: WallNode, nodes: Nodes) {
  const base = nodeLevelFrame(wall.id, nodes).position[1]
  const top = resolveWallTop(wall, getWallPlaneTop(wall, wall.parentId ?? '', nodes), base)
  return { base, top, height: top - base }
}

/** Every removed node must belong to a complete, intentional attachment cascade. */
export function isOwnedAttachmentRemoval(
  previous: Nodes,
  next: Nodes,
  commit?: ReadonlySet<AnyNodeId>,
) {
  if (!commit || Object.values(next).some((n) => previous[n.id]?.type !== n.type)) return false
  const removed = Object.values(previous).filter((n) => !next[n.id])
  if (
    removed.length < 2 ||
    removed.some((n) => !commit.has(n.id) || ['site', 'building', 'level'].includes(n.type))
  )
    return false
  const { byOwner } = indexAttachments(previous)
  const ids = new Set<string>(removed.map((node) => node.id))
  const accounted = new Set<string>()
  for (const host of removed) {
    for (const item of byOwner.get(host.id) ?? []) {
      if (!ids.has(item.id) || !item.owners.every((id) => ids.has(id))) continue
      if (item.id === host.id) continue
      accounted.add(host.id)
      accounted.add(item.id)
    }
  }
  return accounted.size === ids.size
}

type Parameters = PointAttachment['parameters']
export type PointAttachmentProvider<N = AnyNode> = {
  /** Only shape edits can require rebuilding an attached outline. */
  boundaryFields?: readonly (N extends unknown ? keyof N : never)[]
  capture: (
    node: N,
    point: Vec3,
    nodes: Nodes,
  ) => { parameters: Parameters; distance: number } | null
  resolve: (node: N, parameters: Parameters, nodes: Nodes) => Vec3 | null
}

const itemProvider: PointAttachmentProvider = {
  capture(node, point) {
    if (node.type !== 'item' || node.scale.some((v) => Math.abs(v) < 1e-9)) return null
    return {
      parameters: {
        x: point[0] / node.scale[0],
        y: point[1] / node.scale[1],
        z: point[2] / node.scale[2],
        src: node.asset.src,
      },
      distance: 0,
    }
  },
  resolve(node, p) {
    if (node.type !== 'item' || node.asset.src !== p.src) return null
    return [Number(p.x) * node.scale[0], Number(p.y) * node.scale[1], Number(p.z) * node.scale[2]]
  },
}

export const ATTACHMENT_LIFECYCLE_EXTENSION = 'pascal:attachment-lifecycle'
export type AttachmentLifecycle<N = AnyNode> = {
  // Shared fixtures cascade only when the final supporting owner is removed.
  owner: (node: N, nodes: Nodes) => string | readonly string[] | undefined
  detach: (node: N, nodes: Nodes, removed: ReadonlySet<string>) => Partial<N> | undefined
  rebind?: (
    node: N,
    previous: Nodes,
    next: Nodes,
    replacements: ReadonlyMap<string, readonly AnyNode[]>,
  ) => Partial<N> | undefined
  refit?: (
    node: N,
    previous: Nodes,
    next: Nodes,
    changedHosts: ReadonlySet<string>,
  ) => Partial<N> | undefined
}

// Index once per transaction, including third-party hosts with no parametric editor.
export function indexAttachments(nodes: Nodes) {
  const byOwner = new Map<string, { id: AnyNodeId; owners: readonly string[] }[]>()
  const attachments = new Map<AnyNodeId, AttachmentLifecycle>()
  for (const node of Object.values(nodes)) {
    const lifecycle = nodeRegistry.get(node.type)?.extensions?.[ATTACHMENT_LIFECYCLE_EXTENSION] as
      | AttachmentLifecycle
      | undefined
    if (!lifecycle) continue
    attachments.set(node.id, lifecycle)
    const owner = lifecycle.owner(node, nodes)
    if (!owner) continue
    const owners = typeof owner === 'string' ? [owner] : owner
    for (const host of owners) {
      const ids = byOwner.get(host) ?? []
      ids.push({ id: node.id, owners })
      byOwner.set(host, ids)
    }
  }
  return { byOwner, attachments }
}

function attachmentUpdate(id: AnyNodeId, data: Partial<AnyNode>) {
  if (['id', 'type', 'parentId', 'children'].some((key) => Object.hasOwn(data, key)))
    throw new Error('Attachment refitting cannot change graph links')
  return { id, data }
}

// Only a topology operation can establish identity. A later creation at
// identical coordinates is an unrelated host.
export function rebindAttachments(
  previous: Nodes,
  replacements: ReadonlyMap<string, readonly AnyNode[]>,
) {
  const result: { id: AnyNodeId; data: Partial<AnyNode> }[] = []
  if (!replacements.size) return result
  const next = { ...previous }
  for (const id of replacements.keys()) delete next[id]
  for (const hosts of replacements.values()) for (const host of hosts) next[host.id] = host
  for (const [id, lifecycle] of indexAttachments(previous).attachments) {
    const data = lifecycle.rebind?.(previous[id]!, previous, next, replacements)
    if (data) result.push(attachmentUpdate(id, data))
  }
  return result
}

/** Resolve a multi-host outline once, after the whole batch and any deletions. */
export function refitAttachments(
  previous: Nodes,
  next: Nodes,
  updates: readonly { id: AnyNodeId; data: Partial<AnyNode> }[],
) {
  const hosts = new Set<string>()
  for (const { id, data } of updates) {
    const host = next[id]
    if (!host || previous[id]?.type !== host.type) continue
    if (host.type === 'level' && Object.hasOwn(data, 'height')) {
      for (const childId of host.children) {
        const wall = next[childId]
        if (wall?.type === 'wall' && wall.height == null) hosts.add(childId)
      }
    }
    if (provider(host)?.boundaryFields?.some((key) => Object.hasOwn(data, key))) hosts.add(id)
  }
  const result: { id: AnyNodeId; data: Partial<AnyNode> }[] = []
  if (!hosts.size) return result
  for (const [id, lifecycle] of indexAttachments(next).attachments) {
    const node = next[id]!
    if (!lifecycle.refit || previous[id]?.type !== node.type) continue
    const data = lifecycle.refit(node, previous, next, hosts)
    if (data) result.push(attachmentUpdate(id, data))
  }
  return result
}

export function openingFaceDepth(
  node: Extract<AnyNode, { type: 'door' | 'window' }>,
  nodes: Nodes,
) {
  const wall = node.parentId ? nodes[node.parentId] : null
  return Math.max(node.frameDepth, wall?.type === 'wall' ? getWallThickness(wall) : 0) / 2
}

const openingProvider: PointAttachmentProvider = {
  boundaryFields: [
    'width',
    'height',
    'frameDepth',
    'frameThickness',
    'rotation',
    'side',
    'parentId',
    'openingShape',
    'openingKind',
    'doorType',
    'windowType',
    'archHeight',
    'cornerRadius',
    'openingRadiusMode',
    'openingRevealRadius',
    'openingTopRadii',
    'openingCornerRadii',
    'sill',
    'sillDepth',
    'sillThickness',
  ],
  capture(node, [x, y, z], nodes): ReturnType<PointAttachmentProvider['capture']> {
    if ((node.type !== 'window' && node.type !== 'door') || !node.width || !node.height) return null
    const u = Math.max(-0.5, Math.min(0.5, x / node.width))
    const v = Math.max(-0.5, Math.min(0.5, y / node.height))
    if (
      Math.abs(x) <= node.width / 2 &&
      Math.abs(y) <= node.height / 2 &&
      Math.abs(z) >= node.frameDepth / 2 - 1e-6
    ) {
      const section = openingFrameSection(node, u, v)
      if (
        section &&
        section.outer >= 1 - 1e-7 &&
        section.inner <= 1 + 1e-7 &&
        section.outer > section.inner
      ) {
        const side = Math.sign(z) || 1
        return {
          parameters: {
            u,
            v,
            frameT: Math.max(0, Math.min(1, (1 - section.inner) / (section.outer - section.inner))),
            frameYaw: node.rotation[1],
            side,
            z: z - openingFrameFace(node, x, y, side),
          },
          distance: 0,
        }
      }
    }
    const face = openingFaceDepth(node, nodes)
    const side = Math.abs(z) >= face ? Math.sign(z) : 0
    return {
      parameters: {
        u,
        v,
        z: z - side * face,
        side,
        dx: x - u * node.width,
        dy: y - v * node.height,
      },
      distance: 0,
    }
  },
  resolve(node, p, nodes) {
    if (node.type !== 'window' && node.type !== 'door') return null
    if (typeof p.frameT === 'number') {
      const flip = Math.cos(node.rotation[1] - Number(p.frameYaw)) < 0 ? -1 : 1
      const u = Number(p.u) * flip,
        v = Number(p.v)
      const section = openingFrameSection(node, u, v)
      if (!section) return null
      const t = section.inner + (section.outer - section.inner) * p.frameT
      const x = u * t * node.width
      const y = v * t * node.height
      return [x, y, openingFrameFace(node, x, y, Number(p.side) * flip) + Number(p.z) * flip]
    }
    return [
      Number(p.u) * node.width + Number(p.dx ?? 0),
      Number(p.v) * node.height + Number(p.dy ?? 0),
      Number(p.z) + (p.side ? Number(p.side) * openingFaceDepth(node, nodes) : 0),
    ]
  },
}
// Project to the closest boundary edge, retaining the signed distance
// in metres. If a vertex was inserted or deleted the edge index is ambiguous.
const slabProvider: PointAttachmentProvider = {
  capture(node, [x, y, z]) {
    if (node.type !== 'slab') return null
    const ring = node.polygon
    let best: { parameters: Parameters; distance: number } | null = null
    for (const [index, a] of ring.entries()) {
      const b = ring[(index + 1) % ring.length]!
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        length = Math.hypot(dx, dz)
      if (length < 1e-6) continue
      const along = ((x - a[0]) * dx + (z - a[1]) * dz) / length
      const side = ((z - a[1]) * dx - (x - a[0]) * dz) / length
      const t = Math.max(0, Math.min(1, along / length))
      const end = along - t * length
      const distance = Math.hypot(end, side)
      if (
        best &&
        (distance > best.distance + 1e-8 ||
          (Math.abs(distance - best.distance) < 1e-8 &&
            Math.abs(end) >= Math.abs(Number(best.parameters.end))))
      )
        continue
      best = { parameters: { index, count: ring.length, t, side, end, y }, distance }
    }
    return best
  },
  resolve(node, p) {
    if (node.type !== 'slab' || node.polygon.length !== p.count) return null
    const index = Number(p.index)
    const a = node.polygon[index],
      b = node.polygon[(index + 1) % node.polygon.length]
    if (!a || !b) return null
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      length = Math.hypot(dx, dz)
    if (length < 1e-6) return null
    const along = Number(p.t) + Number(p.end) / length
    const offset = Number(p.side) / length
    return [a[0] + dx * along - dz * offset, Number(p.y), a[1] + dz * along + dx * offset]
  },
}
function provider(node: AnyNode): PointAttachmentProvider | undefined {
  return (
    (nodeRegistry.get(node.type)?.extensions?.[POINT_ATTACHMENT_EXTENSION] as
      | PointAttachmentProvider
      | undefined) ??
    (node.type === 'slab'
      ? slabProvider
      : node.type === 'item'
        ? itemProvider
        : node.type === 'window' || node.type === 'door'
          ? openingProvider
          : undefined)
  )
}
function toLocal(frame: Frame, point: Vec3): Vec3 {
  return frame.axes.map((axis) =>
    axis.reduce((sum, v, i) => sum + v * (point[i]! - frame.position[i]!), 0),
  ) as Vec3
}

/** Coordinates are in the registered host's local frame; compound hosts choose a supported child. */
export function capturePointAttachment(
  node: AnyNode,
  point: Vec3,
  nodes: Nodes,
): PointAttachment | undefined {
  const own = provider(node)?.capture(node, point, nodes)
  if (own)
    return { nodeId: node.id, kind: encodeURIComponent(node.type), parameters: own.parameters }
  if (node.type !== 'roof') return undefined
  let best: { binding: PointAttachment; distance: number } | undefined
  const world = transformPoint(nodeLevelFrame(node.id, nodes), point)
  for (const id of node.children) {
    const child = nodes[id]
    if (!child || child.visible === false) continue
    const match = provider(child)?.capture(
      child,
      toLocal(nodeLevelFrame(child.id, nodes), world),
      nodes,
    )
    if (match && (!best || match.distance < best.distance))
      best = {
        binding: {
          nodeId: child.id,
          kind: encodeURIComponent(child.type),
          parameters: match.parameters,
        },
        distance: match.distance,
      }
  }
  return best?.binding
}

const resolvedPoints = new WeakMap<
  PointAttachment,
  { nodes: Nodes; version: number; point: Vec3 | null }
>()
export function resolvePointAttachment(binding: PointAttachment, nodes: Nodes): Vec3 | null {
  const version = getRegistryVersion()
  const cached = resolvedPoints.get(binding)
  if (cached?.nodes === nodes && cached.version === version)
    return cached.point ? [...cached.point] : null
  const node = nodes[binding.nodeId]
  if (!node || encodeURIComponent(node.type) !== binding.kind) return null
  const point = provider(node)?.resolve(node, binding.parameters, nodes)
  const result = point?.every(Number.isFinite) ? point : null
  resolvedPoints.set(binding, { nodes, version, point: result })
  return result ? [...result] : null
}
