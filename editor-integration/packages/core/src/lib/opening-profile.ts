import type { DoorNode } from '../schema/nodes/door'
import type { WindowNode } from '../schema/nodes/window'

export type OpeningRadii = {
  topLeft: number
  topRight: number
  bottomRight: number
  bottomLeft: number
}

export function getClampedArchHeight(
  width: number,
  height: number,
  archHeight: number | undefined,
) {
  return Math.min(Math.max(archHeight ?? width / 2, 0.01), Math.max(height, 0.01))
}

export function getArchBoundaryY(
  x: number,
  halfWidth: number,
  springY: number,
  archHeight: number,
) {
  if (halfWidth <= 1e-6) return springY
  const t = Math.min(Math.abs(x) / halfWidth, 1)
  return springY + archHeight * Math.sqrt(Math.max(1 - t * t, 0))
}

export function getEffectiveOpeningShape(node: DoorNode | WindowNode): DoorNode['openingShape'] {
  if (node.type === 'window') {
    if (
      node.openingKind !== 'opening' &&
      ['sliding', 'single-hung', 'double-hung', 'bay', 'bow'].includes(node.windowType)
    )
      return 'rectangle'
    return node.openingShape ?? 'rectangle'
  }
  return node.doorType === 'folding' ||
    node.doorType === 'pocket' ||
    node.doorType === 'barn' ||
    node.doorType === 'sliding'
    ? 'rectangle'
    : (node.openingShape ?? 'rectangle')
}

export function getRoundedOpeningRadii(
  opening: WindowNode | DoorNode,
  width: number,
  height: number,
): OpeningRadii {
  if (opening.type !== 'window') {
    if (opening.openingRadiusMode === 'individual') {
      const [topLeft = 0, topRight = 0] = opening.openingTopRadii ?? [0.15, 0.15]

      return normalizeOpeningRadii(
        {
          topLeft: Math.max(topLeft, 0),
          topRight: Math.max(topRight, 0),
          bottomRight: 0,
          bottomLeft: 0,
        },
        width,
        height,
      )
    }

    const maxRadius = Math.min(width / 2, height)
    const radius = Math.min(Math.max(opening.cornerRadius ?? 0.15, 0), maxRadius)
    return { topLeft: radius, topRight: radius, bottomRight: 0, bottomLeft: 0 }
  }

  if (opening.openingRadiusMode === 'individual') {
    const [topLeft = 0, topRight = 0, bottomRight = 0, bottomLeft = 0] =
      opening.openingCornerRadii ?? [0.15, 0.15, 0.15, 0.15]

    return normalizeOpeningRadii(
      {
        topLeft: Math.max(topLeft, 0),
        topRight: Math.max(topRight, 0),
        bottomRight: Math.max(bottomRight, 0),
        bottomLeft: Math.max(bottomLeft, 0),
      },
      width,
      height,
    )
  }

  const maxRadius = Math.min(width / 2, height / 2)
  const radius = Math.min(Math.max(opening.cornerRadius ?? 0.15, 0), maxRadius)
  return { topLeft: radius, topRight: radius, bottomRight: radius, bottomLeft: radius }
}

export function normalizeOpeningRadii(
  radii: OpeningRadii,
  width: number,
  height: number,
): OpeningRadii {
  const next = { ...radii }
  const maxScale = Math.min(
    1,
    width / Math.max(next.topLeft + next.topRight, 1e-6),
    width / Math.max(next.bottomLeft + next.bottomRight, 1e-6),
    height / Math.max(next.topLeft + next.bottomLeft, 1e-6),
    height / Math.max(next.topRight + next.bottomRight, 1e-6),
  )

  if (maxScale < 1) {
    next.topLeft *= maxScale
    next.topRight *= maxScale
    next.bottomRight *= maxScale
    next.bottomLeft *= maxScale
  }

  return next
}

// Both the window mesh and attached paths use these native plan dimensions.
export function getBayWindowProfile(node: WindowNode) {
  const innerW = node.width - node.frameThickness * 2
  const projectionDepth = Math.max(node.width * 0.22, 0.28)
  const centerW = innerW * 0.48
  const sideRun = Math.max((innerW - centerW) / 2, 0.01)
  const panelDepth = Math.max(node.frameDepth * 0.72, 0.04)
  const bayFootprint: Array<[number, number]> = [
    [-innerW / 2, 0],
    [-centerW / 2, projectionDepth],
    [centerW / 2, projectionDepth],
    [innerW / 2, 0],
  ]
  return { projectionDepth, centerW, sideRun, panelDepth, bayFootprint }
}

export function getBowWindowProfile(node: WindowNode) {
  const halfSpan = Math.max(0.005, node.width / 2 - node.frameThickness)
  const projectionDepth = Math.max(node.width * 0.18, 0.22)
  const arcZAt = (x: number) => projectionDepth * (1 - (x / halfSpan) ** 2)
  const curveSegments = 28
  // Picking and attachment use the rendered chord between adjacent samples.
  const faceZAt = (x: number) => {
    const step = (2 * halfSpan) / curveSegments
    const u = (x + halfSpan) / step
    const i = Math.floor(u)
    const left = i * step - halfSpan
    return arcZAt(left) * (1 - (u - i)) + arcZAt(left + step) * (u - i)
  }
  return {
    projectionDepth,
    halfSpan,
    arcZAt,
    curveSegments,
    faceZAt,
    panelDepth: node.frameDepth * 0.72,
  }
}

export function insetCornerRadii(
  radii: OpeningRadii,
  inset: number,
  width: number,
  height: number,
) {
  return normalizeOpeningRadii(
    {
      topLeft: Math.max(radii.topLeft - inset, 0),
      topRight: Math.max(radii.topRight - inset, 0),
      bottomRight: Math.max(radii.bottomRight - inset, 0),
      bottomLeft: Math.max(radii.bottomLeft - inset, 0),
    },
    width,
    height,
  )
}

export function getRoundedBoundaryYAtX(
  x: number,
  left: number,
  right: number,
  top: number,
  radii: Pick<OpeningRadii, 'topLeft' | 'topRight'>,
) {
  if (radii.topLeft > 1e-6 && x < left + radii.topLeft) {
    const centerX = left + radii.topLeft
    const centerY = top - radii.topLeft
    const dx = x - centerX
    return centerY + Math.sqrt(Math.max(radii.topLeft * radii.topLeft - dx * dx, 0))
  }

  if (radii.topRight > 1e-6 && x > right - radii.topRight) {
    const centerX = right - radii.topRight
    const centerY = top - radii.topRight
    const dx = x - centerX
    return centerY + Math.sqrt(Math.max(radii.topRight * radii.topRight - dx * dx, 0))
  }

  return top
}

export function getRoundedBottomBoundaryYAtX(
  x: number,
  left: number,
  right: number,
  bottom: number,
  radii: OpeningRadii,
) {
  if (radii.bottomLeft > 1e-6 && x < left + radii.bottomLeft) {
    const centerX = left + radii.bottomLeft
    const centerY = bottom + radii.bottomLeft
    const dx = x - centerX
    return centerY - Math.sqrt(Math.max(radii.bottomLeft * radii.bottomLeft - dx * dx, 0))
  }

  if (radii.bottomRight > 1e-6 && x > right - radii.bottomRight) {
    const centerX = right - radii.bottomRight
    const centerY = bottom + radii.bottomRight
    const dx = x - centerX
    return centerY - Math.sqrt(Math.max(radii.bottomRight * radii.bottomRight - dx * dx, 0))
  }

  return bottom
}

// A ray in normalized opening coordinates intersects the inner and outer
// profiles. The fraction between them stays on the trim when a corner changes.
export function openingFrameSection(node: DoorNode | WindowNode, u: number, v: number) {
  const w = node.width / 2,
    h = node.height / 2
  const thickness = Math.min(node.frameThickness, w - 0.005, h - 0.005)
  if (thickness <= 0 || node.openingKind === 'opening' || (!u && !v)) return
  const shape = getEffectiveOpeningShape(node)
  const radii = shape === 'rounded' ? getRoundedOpeningRadii(node, node.width, node.height) : null
  const dx = u * node.width,
    dy = v * node.height
  const ray = (inset: number) => {
    const a = w - inset,
      b = h - inset
    const radius = radii && insetCornerRadii(radii, inset, 2 * a, 2 * b)
    const rise = getClampedArchHeight(
      2 * a,
      2 * b,
      getClampedArchHeight(node.width, node.height, node.archHeight) - inset,
    )
    const inside = (scale: number) => {
      const x = dx * scale,
        y = dy * scale
      if (radius)
        return (
          y <= getRoundedBoundaryYAtX(x, -a, a, b, radius) &&
          y >= getRoundedBottomBoundaryYAtX(x, -a, a, -b, radius)
        )
      return shape !== 'arch' || y <= getArchBoundaryY(x, a, b - rise, rise)
    }
    let hi = Math.min(
      dx === 0 ? Infinity : a / Math.abs(dx),
      dy === 0 ? Infinity : b / Math.abs(dy),
    )
    if (inside(hi)) return hi
    let lo = 0
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2
      if (inside(mid)) lo = mid
      else hi = mid
    }
    return lo
  }
  return { inner: ray(thickness), outer: ray(0) }
}

export function openingFrameFace(node: DoorNode | WindowNode, x: number, y: number, side: number) {
  const plane = node.frameDepth / 2
  if (node.type !== 'window' || side <= 0 || node.openingKind === 'opening') return side * plane
  // The projected cap covers just the inner half of the outer rail.
  const t = node.frameThickness
  if (Math.abs(y) > (node.height - t) / 2 || Math.abs(x) > node.width / 2 - t) return plane
  if (node.windowType === 'bay') {
    const p = getBayWindowProfile(node)
    const fraction = 1 - Math.max(0, Math.abs(x) - p.centerW / 2) / p.sideRun
    return Math.max(plane, p.projectionDepth * fraction)
  }
  if (node.windowType === 'bow') {
    const p = getBowWindowProfile(node)
    return Math.max(plane, p.faceZAt(x))
  }
  return plane
}
