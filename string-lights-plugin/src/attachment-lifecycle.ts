import type { AttachmentLifecycle } from '@pascal-app/core'
import { refitBoundary } from './boundary-refit'
import {remainingFenceRun} from './fence-refit'
import { planLightContext } from './plan-light'
import { resolveLightNode } from './resolved-light'
import type { StringLightNode } from './schema'
import { rebindWallSupports, remainingWallRun } from './wall-rebind'

export const lightAttachments: AttachmentLifecycle<StringLightNode> = {
  refit: refitBoundary,
  rebind: rebindWallSupports,
  owner(node, nodes) {
    const owner = node.surfaceTargets?.[0]
    if(node.quickMount==='fence'&&node.railSeat?.run&&node.anchors.length===node.points.length&&node.anchors.every(a=>node.surfaceTargets.includes(a.nodeId)&&nodes[a.nodeId]?.type==='fence')){
      return [...new Set(node.anchors.map(a=>a.nodeId))]
    }
    if (owner && node.quickMount === 'eave' && node.closed && node.surfaceTargets.length > 1) {
      const roof = nodes[owner]?.parentId
      if (
        roof &&
        nodes[roof]?.type === 'roof' &&
        node.anchors.every((a) => nodes[a.nodeId]?.parentId === roof)
      )
        return node.surfaceTargets
    }
    const installed = node.quickMount || node.lightZone
    if (node.scatterAttachment && installed && node.scatterAttachment.nodeId === owner)
      return owner
    return installed &&
      owner &&
      node.surfaceTargets.length === 1 &&
      node.points.length === node.anchors.length &&
      node.anchors.every((a) => a.nodeId === owner)
      ? owner
      : undefined
  },
  detach(node, nodes, removed) {
    const lost = node.anchors.filter(
      (a) => removed.has(a.nodeId) || (a.attachment && removed.has(a.attachment.nodeId)),
    )
    const scatter = node.scatterAttachment
    const lostVolume =
      scatter &&
      (removed.has(scatter.nodeId) ||
        scatter.points.some((p) => p.attachment && removed.has(p.attachment.nodeId)))
    const targets = node.surfaceTargets.filter((id) => !removed.has(id))
    if (!lost.length && !lostVolume && targets.length === node.surfaceTargets.length) {
      if (node.quickMount === 'eave' && node.boundary?.sections && targets[0]) {
        const parent = nodes[targets[0]]?.parentId
        if (parent && [...removed].some((id) => nodes[id]?.parentId === parent)) {
          const next = { ...nodes }
          for (const id of removed) delete next[id]
          const fit = refitBoundary(node, nodes, next, removed)
          if (fit) return fit
        }
      }
      if (node.boundary?.detached?.some((e) => removed.has(e.nodeId))) {
        const detached = node.boundary.detached.filter((e) => !removed.has(e.nodeId))
        const otherHosts = detached.some((e) => !targets.includes(e.nodeId))
        return { boundary: { ...node.boundary, detached: otherHosts ? detached : undefined } }
      }
      return
    }
    const fence=remainingFenceRun(node,nodes,removed)
    if(fence)return fence
    const patch: Partial<StringLightNode> = {
      surfaceTargets: targets,
      quickMount: undefined,
      lightZone: undefined,
      fenceSide:undefined,railSeat:undefined,
      frameRange: undefined,frameSeat:undefined,
      winding: undefined,
      boundary: undefined,
      foliage: undefined,
    }
    if (!lost.length && !lostVolume) return patch
    if (node.quickMount === 'eave' && node.closed && targets.length) {
      const next = { ...nodes }
      for (const id of removed) delete next[id]
      const refitted = refitBoundary(node, nodes, next, removed)
      if (refitted) return refitted
    }
    const wall = remainingWallRun(node, nodes, removed)
    if (wall) return wall
    const snapshot = resolveLightNode(
      node,
      planLightContext(node, (id) => nodes[id], nodes),
    ).node
    if (lostVolume) {
      patch.scatterAttachment = null
      patch.scatterFrame = snapshot.scatterFrame
    }
    if (lost.length) {
      const broken = new Set(lost.map((a) => a.index))
      // Preserve live coordinates only at lost supports. Applying deltas to
      // the surviving saved points as well would move them twice on re-open.
      patch.points = node.points.map((p, i) => (broken.has(i) ? snapshot.points[i]! : p))
      patch.anchors = node.anchors.filter((a) => !broken.has(a.index))
      patch.missingSupports = [...new Set([...(node.missingSupports ?? []), ...broken])].sort(
        (a, b) => a - b,
      )
    }
    return patch
  },
}
