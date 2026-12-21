import type { NodeCopyExtension } from '@pascal-app/core'
import { snapshotPlanLightSupports } from './plan-light'
import type { StringLightNode } from './schema'

export const lightCopy: NodeCopyExtension<StringLightNode> = {
  snapshot(node, nodes) {
    if (!node.anchors.length && !node.blend && !node.scatterAttachment) return
    const current = snapshotPlanLightSupports(node, (id) => nodes[id], nodes)
    return {
      points: current.points,
      anchors: current.anchors,
      sag: current.sag,
      spanSag: current.spanSag,
      curve: current.curve,
      tangents: current.tangents,
      spanKinds: current.spanKinds,
      closed: current.closed,
      scatterFrame: current.scatterFrame,
      scatterAttachment: current.scatterAttachment,
    }
  },
  finalize(source, clone, ids) {
    if (source.parentId === clone.parentId) return
    return {
      lightZone: source.surfaceTargets.some((id) => ids.has(id)) ? clone.lightZone : undefined,
      scatterAttachment:
        source.scatterAttachment &&
        ids.has(source.scatterAttachment.nodeId) &&
        source.scatterAttachment.points.every(
          (point) => !point.attachment || ids.has(point.attachment.nodeId),
        )
          ? clone.scatterAttachment
          : null,
      ...(clone.boundary?.detached || clone.boundary?.sections
        ? {
            boundary: {
              ...clone.boundary,
              sections: source.boundary?.sections?.some((id) => ids.has(id))
                ? clone.boundary.sections?.filter((_, i) => ids.has(source.boundary!.sections![i]!))
                : undefined,
              detached: clone.boundary.detached?.filter((_, i) =>
                ids.has(source.boundary!.detached![i]!.nodeId),
              ),
            },
          }
        : {}),
      surfaceTargets: clone.surfaceTargets.filter((_, index) =>
        ids.has(source.surfaceTargets[index]!),
      ),
      anchors: clone.anchors.filter((_, index) => {
        const anchor = source.anchors[index]!
        return ids.has(anchor.nodeId) && (!anchor.attachment || ids.has(anchor.attachment.nodeId))
      }),
      blend:
        source.blend && ids.has(source.blend.fromId) && ids.has(source.blend.toId)
          ? clone.blend
          : null,
    }
  },
}
