import {
  type AnyNode,
  type BezierHandles,
  type DoorNode,
  fitBezierPath,
  getArchBoundaryY,
  getBayWindowProfile,
  getBowWindowProfile,
  getClampedArchHeight,
  getEffectiveOpeningShape,
  getRoundedOpeningRadii,
  insetCornerRadii,
  openingFaceDepth,
  openingFrameFace,
  pathPointDistance,
  straightBezierHandles,
  surfaceBand,
  type WindowNode,
} from '@pascal-app/core'
import { direction, nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import { Vector3 } from 'three'
import { captureLightAnchor } from './attachment'
import { cutFrame } from './frame-section'
import { surfaceOffset } from './bulb-shape'
import type { LightSettings, StringLightNode, Vec3 } from './schema'

type Host = WindowNode | DoorNode
type Scene = Readonly<Record<string, AnyNode>>
export type FrameRange = NonNullable<LightSettings['frameRange']>
type Span = 'left' | 'top' | 'right' | 'bottom'

export function frameRange(n: LightSettings): FrameRange {
  return n.closed ? 'outline' : (n.frameRange ?? (n.points.length === 2 ? 'top' : 'three'))
}

export function openingExteriorSide(nodes: Scene, host: Host) {
  const wall = host.parentId ? nodes[host.parentId] : undefined
  const flipped = Math.cos(host.rotation[1]) < 0 ? -1 : 1
  return wall?.type === 'wall' && wall.frontSide === 'exterior'
    ? flipped
    : wall?.type === 'wall' && wall.backSide === 'exterior'
      ? -flipped
      : host.side === 'back'
        ? -1
        : 1
}

export type FrameSeat = NonNullable<LightSettings['frameSeat']>
export const middleFrame: FrameSeat = { across: 0.5, inset: 0 }

// The front face of the trim can be recessed into a much thicker wall.
// A small edge reserve keeps the *wire* off the reveal and out of the glass.
export function frameBand(host: Host, radius: number) {
  const width = Math.max(
    0,
    Math.min(host.frameThickness, host.width / 2 - 0.005, host.height / 2 - 0.005),
  )
  return surfaceBand(width, radius)
}

export function frameGuide(
  nodes: Scene,
  host: Host,
  range: FrameRange,
  clearance: number,
  clip = false,
  sideHint?: number,
  seat: FrameSeat = middleFrame,
  radius = 0.002,
) {
  const axes = nodeLevelFrame(host.id, nodes)
  const exterior = openingExteriorSide(nodes, host)
  const side = Math.sign(sideHint ?? 0) || exterior
  const normal = axes.axes[2].map((v) => v * side) as Vec3
  const band = frameBand(host, radius)
  // Bare openings have no trim. Attach at the masonry reveal.
  const frameSeat =
    host.openingKind !== 'opening' && band.width > 0
      ? { ...seat, inset: Math.min(radius, seat.inset) }
      : undefined
  const contact = surfaceBand(band.width, radius, frameSeat?.across, frameSeat?.inset)
  const inset = frameSeat ? contact.offset : 0
  const skin = contact.skin
  const sill =
    host.type === 'window' &&
    host.sill &&
    host.openingKind !== 'opening' &&
    side > 0 &&
    !['bow', 'bay'].includes(host.windowType)
      ? host
      : undefined
  const depth = openingFaceDepth(host, nodes)
  const z = frameSeat
    ? side * (host.frameDepth / 2 + skin)
    : side *
      Math.max(
        depth + Math.max(0.055, clearance),
        sill ? sill.frameDepth / 2 + sill.sillDepth + clearance : 0,
      )
  const offset = (key: Span) => {
    const sides = frameSeat?.sides
    return sides ? band.edge + band.travel * sides[key] : inset
  }
  const width = host.width - offset('left') - offset('right')
  const height = host.height - offset('top') - offset('bottom')
  const shape = getEffectiveOpeningShape(host)
  const margin = frameSeat
    ? 0
    : clip && shape === 'rounded'
      ? 0.045 + Math.max(0, host.openingRevealRadius ?? 0.025)
      : 0.045
  const r =
    shape === 'rounded'
      ? insetCornerRadii(
          getRoundedOpeningRadii(host, host.width, host.height),
          inset,
          width,
          height,
        )
      : { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 }
  const section = typeof range === 'object' ? range : undefined
  const closed = (range === 'outline' || !!section) && host.type === 'window'
  const frameRange: FrameRange = section ?? (closed ? 'outline' : range === 'top' ? 'top' : 'three')
  const local: Vec3[] = []
  const tangents: BezierHandles[] = []
  const parts: Span[] = []
  const kinds: NonNullable<LightSettings['spanKinds']> = []
  function add(part: Span, point: Vec3, handles?: [Vec3, Vec3]) {
    const last = local.at(-1)
    if (last && pathPointDistance(last, point) < 1e-6) return
    const t: BezierHandles = { incoming: [0, 0, 0], outgoing: [0, 0, 0] }
    if (last) {
      const [outgoing, incoming] = handles ?? straightBezierHandles(last, point)
      tangents.at(-1)!.outgoing = outgoing
      t.incoming = incoming
      kinds.push(handles ? 'bezier' : 'straight')
      parts.push(part)
    }
    local.push(point)
    tangents.push(t)
  }
  const arc = (part: Span, at: (u: number) => Vec3, steps: number) => {
    const guide = fitBezierPath(
      at,
      Array.from({ length: steps + 1 }, (_, i) => i / steps),
    )
    for (let i = 1; i < guide.points.length; i++)
      add(part, guide.points[i]!, [guide.tangents[i - 1]!.outgoing, guide.tangents[i]!.incoming])
  }
  const corner = (part: Span, x: number, y: number, radius: number, from: number, to: number) => {
    if (radius <= 1e-6) return
    const point = (u: number): Vec3 => {
      const a = ((from + (to - from) * u) * Math.PI) / 2
      return [x + (radius + margin) * Math.cos(a), y + (radius + margin) * Math.sin(a), z]
    }
    add(part, point(0))
    arc(part, point, Math.ceil(Math.abs(from - to) * 2))
  }
  const left = -host.width / 2 + offset('left') - margin,
    right = host.width / 2 - offset('right') + margin
  const top = host.height / 2 - offset('top')
  const half = (right - left) / 2 - margin,
    center = (right + left) / 2
  const rise =
    shape === 'arch'
      ? getClampedArchHeight(
          2 * half,
          top + host.height / 2 - offset('bottom'),
          getClampedArchHeight(host.width, host.height, host.archHeight) - offset('top'),
        )
      : 0
  const spring = top - rise
  const base =
    host.type === 'door'
      ? -host.height / 2 + Math.min(0.09, host.height / 4)
      : -host.height / 2 +
        offset('bottom') -
        (!frameSeat && clip && sill ? Math.max(margin, sill.sillThickness + 0.034) : margin)
  // Projected caps overlap the inner half of the fixed frame. The outer
  // half stays flat. Older guides extended past both returns.
  const projected =
    (frameSeat ? Math.max(offset('top'), offset('bottom')) >= host.frameThickness / 2 : !clip) &&
    side > 0 &&
    host.type === 'window' &&
    host.openingKind !== 'opening' &&
    host.width > host.frameThickness * 2 + 0.01 &&
    host.height > host.frameThickness * 2 + 0.01 &&
    (host.windowType === 'bay' || host.windowType === 'bow')
      ? host
      : undefined
  const ledge = (part: 'top' | 'bottom', y: number) => {
    const reverse = part === 'bottom'
    const start = reverse ? right : left,
      end = reverse ? left : right
    if (!local.length || Math.abs(local.at(-1)![1] - y) > 1e-6)
      add(reverse ? 'right' : 'left', [start, y, z])
    else add(part, [start, y, z])
    if (projected && frameSeat && offset(part) >= host.frameThickness / 2) {
      // Split the actual cap profile where it emerges through the frame.
      // A diagonal shortcut here leaves a floating chord at both ends.
      const plane = host.frameDepth / 2
      const face = (x: number) => openingFrameFace(projected, x, y, side)
      const xs =
        projected.windowType === 'bay'
          ? getBayWindowProfile(projected).bayFootprint.map((p) => p[0])
          : (() => {
              const { halfSpan, curveSegments } = getBowWindowProfile(projected)
              return Array.from(
                { length: curveSegments + 1 },
                (_, i) => halfSpan * ((2 * i) / curveSegments - 1),
              )
            })()
      if (reverse) xs.reverse()
      for (let i = 1; i < xs.length; i++) {
        const a = xs[i - 1]!,
          b = xs[i]!
        const za = face(a),
          zb = face(b)
        if (za > plane !== zb > plane) {
          let low = za > plane ? b : a,
            high = za > plane ? a : b
          for (let k = 0; k < 25; k++) {
            const mid = (low + high) / 2
            if (face(mid) > plane) high = mid
            else low = mid
          }
          add(part, [low, y, z])
        }
        if (zb > plane) {
          const p: Vec3 = [b, y, zb + skin]
          add(
            part,
            p,
            projected.windowType === 'bow' ? straightBezierHandles(local.at(-1)!, p) : undefined,
          )
        }
      }
    } else if (projected?.windowType === 'bay' && !frameSeat) {
      const { bayFootprint, panelDepth } = getBayWindowProfile(projected)
      const away = panelDepth / 2 + clearance + 0.018
      for (const [x, depth] of bayFootprint.slice(1, 3)) {
        add(part, [
          (reverse ? -1 : 1) * (x + Math.sign(x) * away * 0.5),
          y,
          Math.max(z, depth + away),
        ])
      }
    } else if (projected?.windowType === 'bow' && !frameSeat) {
      const { halfSpan, arcZAt, projectionDepth, panelDepth } = getBowWindowProfile(projected)
      const reach = Math.max(0, projectionDepth + panelDepth / 2 + clearance + 0.018 - z)
      arc(
        part,
        (u) => [
          start * (1 - 2 * u),
          y,
          z + (reach * arcZAt(halfSpan * (1 - 2 * u))) / projectionDepth,
        ],
        2,
      )
      return
    }
    add(part, [end, y, z])
  }
  if (frameRange !== 'top') {
    if (r.bottomLeft > 1e-6)
      corner(
        'left',
        left + margin + r.bottomLeft,
        base + margin + r.bottomLeft,
        r.bottomLeft,
        closed ? 3 : 2.5,
        2,
      )
    else if (base < spring - r.topLeft) add('left', [left, base, z])
  }
  if (projected) ledge('top', top + margin)
  else if (shape === 'arch') {
    add('left', [left, spring, z])
    // Offset along the real ellipse normal. Scaling its two radii changes
    // the distance to the frame on a shallow arch.
    arc(
      'top',
      (u) => {
        const a = (1 - u) * Math.PI,
          x = half * Math.cos(a)
        const y = getArchBoundaryY(x, half, spring, rise)
        const nx = rise * Math.cos(a),
          ny = half * Math.sin(a)
        const d = margin / Math.hypot(nx, ny)
        return [center + x + d * nx, y + d * ny, z]
      },
      8,
    )
  } else {
    if (r.topLeft > 1e-6) {
      add('left', [left, top - r.topLeft, z])
      corner('top', left + margin + r.topLeft, top - r.topLeft, r.topLeft, 2, 1)
    } else add('left', [left, top + margin, z])
    if (r.topRight > 1e-6)
      corner('top', right - margin - r.topRight, top - r.topRight, r.topRight, 1, 0)
    else add('top', [right, top + margin, z])
  }
  if (frameRange !== 'top') {
    if (r.bottomRight > 1e-6)
      corner(
        'right',
        right - margin - r.bottomRight,
        base + margin + r.bottomRight,
        r.bottomRight,
        0,
        closed ? -1 : -0.5,
      )
    else if (base < spring - r.topRight) add('right', [right, base, z])
  }
  if (closed) {
    if (projected) ledge('bottom', base)
    add('bottom', local[0]!)
    // A circular window closes on the final curved span.
    tangents[0]!.incoming = tangents.pop()!.incoming
    local.pop()
  }
  const full = { points: local, tangents, spanKinds: kinds, parts, closed }
  const guide = section ? cutFrame(full, parts, section) : full
  const points = guide.points.map((p) => transformPoint(axes, p))
  const anchors = guide.points.map((localPosition, index) => ({
    nodeId: host.id,
    localPosition,
    index,
    referencePosition: points[index]!,
    normal,
  }))
  const curved = guide.spanKinds.includes('bezier')
  return {
    parts: guide.parts,
    path: {
      frameSeat,
      frameRange,
      points,
      anchors,
      closed: closed && !section,
      curve: curved ? 'bezier' : 'straight',
      spanKinds: curved ? guide.spanKinds : [],
      tangents: curved
        ? guide.tangents.map((t) => ({
            incoming: direction(axes, t.incoming),
            outgoing: direction(axes, t.outgoing),
          }))
        : [],
    } satisfies Partial<LightSettings>,
  }
}

function matchesFrame(n: StringLightNode, path: ReturnType<typeof frameGuide>['path']) {
  if (
    n.closed !== path.closed ||
    n.curve !== path.curve ||
    n.points.length !== path.points.length ||
    n.spanSag.length
  )
    return false
  if (n.spanKinds?.some((kind, i) => kind !== (path.spanKinds[i] ?? path.curve))) return false
  return path.anchors.every((a, i) => {
    const saved = n.anchors[i],
      t = n.tangents?.[i],
      expected = path.tangents[i]
    return (
      saved &&
      saved.index === i &&
      saved.nodeId === a.nodeId &&
      Math.abs(
        saved.localPosition[2] -
          n.anchors[0]!.localPosition[2] -
          (a.localPosition[2] - path.anchors[0]!.localPosition[2]),
      ) < 1e-5 &&
      pathPointDistance(n.points[i]!, saved.referencePosition) < 1e-5 &&
      Math.hypot(
        saved.localPosition[0] - a.localPosition[0],
        saved.localPosition[1] - a.localPosition[1],
      ) < 1e-5 &&
      (!t || !expected
        ? !t && !expected
        : pathPointDistance(t.incoming, expected.incoming) < 1e-5 &&
          pathPointDistance(t.outgoing, expected.outgoing) < 1e-5)
    )
  })
}

export function automaticFrame(n: StringLightNode, nodes: Scene) {
  if (
    (n.quickMount !== 'window' && n.quickMount !== 'door') ||
    n.mode !== 'path' ||
    n.canopy ||
    n.blend ||
    n.points.length !== n.anchors.length ||
    n.missingSupports?.length ||
    n.position.some(Boolean) ||
    n.rotation.some(Boolean)
  )
    return
  const id = n.surfaceTargets[0]
  const host = id && nodes[id]
  if (!host || host.type !== n.quickMount) return
  const range = frameRange(n)
  const clearance = surfaceOffset(n, new Vector3(0, 0, 1))
  const side = n.anchors[0]?.localPosition[2]
  const before = frameGuide(
    nodes,
    host,
    range,
    clearance,
    n.fixture === 'clip',
    side,
    n.frameSeat,
    n.cableRadius,
  )
  if (matchesFrame(n, before.path)) return { id, range, clearance, before }
}

export function refitFrame(
  n: StringLightNode,
  previous: Scene,
  next: Scene,
  changed: ReadonlySet<string>,
) {
  const id = n.surfaceTargets[0]
  const host = id && next[id]
  if (
    !host ||
    (host.type !== 'window' && host.type !== 'door') ||
    (!changed.has(host.id) && !(host.parentId && changed.has(host.parentId)))
  )
    return
  const match = automaticFrame(n, previous)
  if (!match) return
  const prior = previous[host.id]
  if (prior?.type !== 'window' && prior?.type !== 'door') return
  const side = n.anchors[0]!.localPosition[2] * Math.cos(host.rotation[1] - prior.rotation[1])
  return rebuildFrame(n, next, host, match.range, match.clearance, side, match.before.parts)
}

export function changeFrameProduct(
  current: StringLightNode,
  updated: StringLightNode,
  nodes: Scene,
) {
  const match = automaticFrame(current, nodes)
  if (!match) return
  const host = nodes[match.id]
  if (host?.type !== 'door' && host?.type !== 'window') return
  if (updated.fixture === 'stake') throw new Error('地插灯需要地面路径，请在地面新建。')
  const range = updated.fixture === 'icicle' || updated.fixture === 'curtain' ? 'top' : match.range
  return rebuildFrame(
    updated,
    nodes,
    host,
    range,
    surfaceOffset(updated, new Vector3(0, 0, 1)),
    current.anchors[0]!.localPosition[2],
    match.before.parts,
  )
}

function rebuildFrame(
  n: StringLightNode,
  next: Scene,
  host: Host,
  range: FrameRange,
  clearance: number,
  side: number,
  old: Span[],
) {
  const { path, parts } = frameGuide(
    next,
    host,
    range,
    clearance,
    n.fixture === 'clip',
    side,
    n.frameSeat,
    n.cableRadius,
  )
  const skippedSpans = n.skippedSpans?.length
    ? parts.flatMap((key, i) => {
        const a = parts.indexOf(key),
          count = parts.lastIndexOf(key) - a + 1
        const start = old.indexOf(key),
          size = old.lastIndexOf(key) - start + 1
        if (start < 0) return []
        return n.skippedSpans!.some(
          (j) =>
            old[j] === key &&
            (j - start) * count < (i - a + 1) * size &&
            (j - start + 1) * count > (i - a) * size,
        )
          ? [i]
          : []
      })
    : n.skippedSpans
  return { ...path, skippedSpans, anchors: path.anchors.map((a) => captureLightAnchor(a, next)) }
}

export function fullFrame(nodes: Scene, host: Host, value: LightSettings) {
  return frameGuide(
    nodes,
    host,
    'outline',
    surfaceOffset(value, new Vector3(0, 0, 1)),
    value.fixture === 'clip',
    value.anchors[0]?.localPosition[2],
    value.frameSeat,
    value.cableRadius,
  )
}
