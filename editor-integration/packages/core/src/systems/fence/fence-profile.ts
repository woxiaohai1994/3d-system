import type { FenceNode } from '../../schema'
import { getFenceCenterlineLength } from './fence-centerline'

function getStyleDefaults(style: FenceNode['style']) {
  if (style === 'privacy') {
    return { spacingFactor: 0.42, postFactor: 1.35, baseFactor: 1.2, topFactor: 1.2 }
  }

  if (style === 'rail') {
    return { spacingFactor: 0.68, postFactor: 0.8, baseFactor: 0.85, topFactor: 0.85 }
  }

  return { spacingFactor: 0.3, postFactor: 0.55, baseFactor: 1, topFactor: 0.75 }
}

/** The cap can be much narrower than the panel. Hosts and attached objects
 * must agree on its actual section, including the floating base and end posts. */
export function getFenceProfile(fence: FenceNode) {
  const horizontal = fence.style === 'horizontal'
  const { spacingFactor, postFactor, baseFactor, topFactor } = getStyleDefaults(fence.style)
  const panelDepth = Math.max(fence.thickness, 0.03)
  const isFloating = fence.baseStyle === 'floating'
  const clearance = Math.max(fence.groundClearance, 0)
  const baseY = isFloating ? clearance : 0
  const baseHeight = Math.max(fence.baseHeight * (horizontal ? 1 : baseFactor), 0.04)
  const topRailHeight = Math.max(fence.topRailHeight * (horizontal ? 1 : topFactor), 0.01)
  const verticalHeight = Math.max(fence.height - baseHeight - topRailHeight, 0.08)
  const postWidth = horizontal
    ? Math.max(fence.postSize * 1.4, 0.04)
    : Math.max(fence.postSize * postFactor, 0.01)
  const spacing = horizontal
    ? Math.max(fence.postSpacing, postWidth * 1.4)
    : Math.max(fence.postSpacing * spacingFactor, postWidth * 1.2)
  const edgeInset = Math.max(fence.edgeInset ?? 0.015, horizontal ? postWidth * 0.5 : 0.005)
  const railDepth = horizontal
    ? Math.max(postWidth * 0.78, 0.02)
    : Math.max(panelDepth * 0.55, 0.018)
  return {
    panelDepth,
    isFloating,
    clearance,
    baseY,
    baseHeight,
    topRailHeight,
    verticalHeight,
    postWidth,
    spacing,
    edgeInset,
    railDepth,
    railTop: baseY + baseHeight + verticalHeight + topRailHeight,
    railInset: horizontal ? edgeInset : 0,
  }
}

/** The cap edges are chords between these stations. Attachments follow the
 * chords too, otherwise the ideal spline separates from the solid at bends. */
export function fenceSectionStations(fence: FenceNode, start = 0, end = 1) {
  const length = getFenceCenterlineLength(fence) * Math.max(0.0001, end - start)
  const count = Math.max(1, Math.ceil(length / (fence.style === 'horizontal' ? 0.2 : 0.18)))
  return Array.from({ length: count + 1 }, (_, i) => start + (end - start) * (i / count))
}

export function getHorizontalFencePosts(fence: FenceNode) {
  const { spacing, postWidth, baseHeight, verticalHeight, topRailHeight, clearance } =
    getFenceProfile(fence)
  const length = Math.max(getFenceCenterlineLength(fence), 0.01)
  const cap = fence.postCap ?? 'pyramid'
  return {
    postCount: Math.max(2, Math.floor(length / spacing) + 1),
    postHeight: baseHeight + verticalHeight + topRailHeight + clearance,
    cap,
    capWidth: postWidth * (cap === 'flat' ? 1.22 : cap === 'pyramid' ? 1.18 : 1),
    capHeight:
      cap === 'none' ? 0 : Math.max(postWidth * 0.32, 0.03) * (cap === 'pyramid' ? 1.8 : 1),
  }
}
