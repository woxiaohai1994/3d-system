import {
  type AnyNodeId,
  type FenceNode,
  fenceSectionStations,
  getFenceCenterlineFrameAt,
  getFenceCenterlineLength,
  getFenceProfile,
  getHorizontalFencePosts,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type FencePart = {
  geometry?: THREE.BufferGeometry
  position: [number, number, number]
  rotationY?: number
  scale: [number, number, number]
  // A `pyramid` part is a 4-sided cone (square base aligned to the part axes),
  // used for peaked post caps. Defaults to a box.
  shape?: 'box' | 'pyramid'
}

function createFencePartGeometry(part: FencePart) {
  if (part.geometry) {
    return part.geometry
  }
  const geometry =
    part.shape === 'pyramid'
      ? new THREE.ConeGeometry(0.5, 1, 4, 1, false, Math.PI / 4)
      : new THREE.BoxGeometry(1, 1, 1)
  geometry.scale(part.scale[0], part.scale[1], part.scale[2])
  if (part.rotationY) {
    geometry.rotateY(part.rotationY)
  }
  geometry.translate(part.position[0], part.position[1], part.position[2])
  applyFenceUVs(geometry)
  return geometry
}

function getFencePointAt(fence: FenceNode, t: number) {
  const frame = getFenceCenterlineFrameAt(fence, t)
  return {
    point: frame.point,
    tangentAngle: Math.atan2(frame.tangent.y, frame.tangent.x),
  }
}

function createFenceCurveBlockPart(
  fence: FenceNode,
  startT: number,
  endT: number,
  centerY: number,
  height: number,
  depth: number,
): FencePart | null {
  if (endT - startT <= 1e-5) return null
  const halfHeight = height / 2
  const halfDepth = depth / 2
  const centerlineLength = getFenceCenterlineLength(fence)
  const startDistance = startT * centerlineLength
  const endDistance = endT * centerlineLength
  const bottomY = centerY - halfHeight
  const topY = centerY + halfHeight
  const corners: Array<[number, number, number]> = []

  for (const t of [startT, endT]) {
    const frame = getFencePointAt(fence, t)
    const normalX = -Math.sin(frame.tangentAngle)
    const normalZ = Math.cos(frame.tangentAngle)

    const outerX = frame.point.x + normalX * halfDepth
    const outerZ = frame.point.y + normalZ * halfDepth
    const innerX = frame.point.x - normalX * halfDepth
    const innerZ = frame.point.y - normalZ * halfDepth

    corners.push(
      [outerX, bottomY, outerZ],
      [innerX, bottomY, innerZ],
      [outerX, topY, outerZ],
      [innerX, topY, innerZ],
    )
  }

  const positions: number[] = []
  const uvs: number[] = []
  const pushVertex = (index: number, uv: [number, number]) => {
    positions.push(...corners[index]!)
    uvs.push(...uv)
  }

  const pushQuad = (
    a: number,
    b: number,
    c: number,
    d: number,
    uvA: [number, number],
    uvB: [number, number],
    uvC: [number, number],
    uvD: [number, number],
  ) => {
    pushVertex(a, uvA)
    pushVertex(b, uvB)
    pushVertex(c, uvC)
    pushVertex(a, uvA)
    pushVertex(c, uvC)
    pushVertex(d, uvD)
  }

  const topOuterV = topY
  const topInnerV = topY + depth
  const innerTopV = topInnerV
  const innerBottomV = topInnerV + height
  const bottomInnerV = bottomY - depth

  pushQuad(
    0,
    4,
    6,
    2,
    [startDistance, bottomY],
    [endDistance, bottomY],
    [endDistance, topY],
    [startDistance, topY],
  )
  pushQuad(
    1,
    3,
    7,
    5,
    [startDistance, innerBottomV],
    [startDistance, innerTopV],
    [endDistance, innerTopV],
    [endDistance, innerBottomV],
  )
  pushQuad(
    2,
    6,
    7,
    3,
    [startDistance, topOuterV],
    [endDistance, topOuterV],
    [endDistance, topInnerV],
    [startDistance, topInnerV],
  )
  pushQuad(
    0,
    1,
    5,
    4,
    [startDistance, bottomY],
    [startDistance, bottomInnerV],
    [endDistance, bottomInnerV],
    [endDistance, bottomY],
  )
  pushQuad(0, 2, 3, 1, [0, bottomY], [0, topY], [depth, innerTopV], [depth, innerBottomV])
  pushQuad(4, 5, 7, 6, [0, bottomY], [depth, innerBottomV], [depth, innerTopV], [0, topY])

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3),
  )
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute('uv2', new THREE.Float32BufferAttribute(new Float32Array(uvs), 2))
  geometry.computeVertexNormals()

  return {
    geometry,
    position: [0, 0, 0],
    scale: [1, 1, 1],
  }
}

function createFenceCurveBlockParts(
  fence: FenceNode,
  startT: number,
  endT: number,
  centerY: number,
  height: number,
  depth: number,
): FencePart[] {
  const stations = fenceSectionStations(fence, startT, endT)
  const parts: FencePart[] = []

  for (let index = 1; index < stations.length; index += 1) {
    const segmentStartT = stations[index - 1]!
    const segmentEndT = stations[index]!
    const part = createFenceCurveBlockPart(
      fence,
      segmentStartT,
      segmentEndT,
      centerY,
      height,
      depth,
    )
    if (part) parts.push(part)
  }

  return parts
}

function applyFenceUVs(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')

  if (!(position && normal)) return

  // World-scale triplanar UVs: 1 UV unit = 1 metre, sampled from the part's
  // local-space (already translated into fence space) coordinates with NO
  // per-part origin shift. A shared origin keeps a tiled finish continuous
  // across posts, rails, and infill instead of restarting the tile at each
  // part's own min corner (the previous behaviour, which broke the 1 m
  // contract and made adjacent parts mistile).
  const uvs = new Float32Array(position.count * 2)

  for (let index = 0; index < position.count; index += 1) {
    const px = position.getX(index)
    const py = position.getY(index)
    const pz = position.getZ(index)
    const nx = Math.abs(normal.getX(index))
    const ny = Math.abs(normal.getY(index))
    const nz = Math.abs(normal.getZ(index))

    let u = 0
    let v = 0

    if (ny >= nx && ny >= nz) {
      u = px
      v = pz
    } else if (nx >= nz) {
      u = pz
      v = py
    } else {
      u = px
      v = py
    }

    uvs[index * 2] = u
    uvs[index * 2 + 1] = v
  }

  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('uv2', new THREE.Float32BufferAttribute(uvs.slice(), 2))
}

// Paint slots map 1:1 to the fence panel's build options (Structure + the
// showInfill toggle): the end posts, the infill slats between them, the base
// kickboard, and the top rail.
export type FenceSlotId = 'posts' | 'infill' | 'base' | 'rail'

export type FenceSlotParts = Record<FenceSlotId, FencePart[]>

/**
 * Horizontal-board fence — composite cladding boards stacked between square
 * intermediate posts (each capped), instead of the vertical pickets the other
 * styles draw. Posts march along the whole span at `postSpacing` (not just the
 * two ends), the boards run full-length so they curve with the fence, and a
 * thin reveal between boards leaves the groove shadow that reads as cladding.
 */
function createHorizontalFenceParts(fence: FenceNode): FenceSlotParts {
  const posts: FencePart[] = []
  const infill: FencePart[] = []
  const base: FencePart[] = []
  const rail: FencePart[] = []

  const length = Math.max(getFenceCenterlineLength(fence), 0.01)
  const {
    panelDepth,
    isFloating,
    baseHeight,
    topRailHeight,
    verticalHeight,
    baseY,
    postWidth,
    edgeInset,
    railDepth,
  } = getFenceProfile(fence)
  const showInfill = fence.showInfill ?? true
  const postDepth = postWidth
  const boardDepth = Math.min(panelDepth, postDepth - 0.012)
  // Stop the horizontal boards / base / rail at the inner faces of the
  // end posts. Letting curved spans run all the way to t=0/1 makes them
  // overlap the terminal post mesh and creates the broken seam/notch seen
  // at curve ends.
  const startInsetT = Math.min(0.499, edgeInset / length)
  const endInsetT = Math.max(0.501, 1 - edgeInset / length)

  // Grounded fences get a kickboard along the bottom; floating ones don't.
  if (!isFloating) {
    base.push(
      ...createFenceCurveBlockParts(
        fence,
        startInsetT,
        endInsetT,
        baseY + baseHeight / 2,
        baseHeight,
        postDepth * 0.92,
      ),
    )
  }

  // Stack full-length boards between the kickboard and the top rail. The board
  // height is derived to evenly fill the panel around a ~0.145 m target, with a
  // constant reveal between each so the count adapts to any fence height.
  if (showInfill) {
    const reveal = Math.max(fence.slatGap ?? 0.01, 0)
    const infillBottom = baseY + baseHeight
    if (reveal < 0.002) {
      // No reveal → one flush panel, so the stacked-board edge seams don't
      // read as faint lines where the user asked for a smooth surface.
      infill.push(
        ...createFenceCurveBlockParts(
          fence,
          startInsetT,
          endInsetT,
          infillBottom + verticalHeight / 2,
          verticalHeight,
          boardDepth,
        ),
      )
    } else {
      const boardCount = Math.max(1, Math.round(verticalHeight / (0.145 + reveal)))
      const slabHeight = Math.max((verticalHeight - reveal * (boardCount - 1)) / boardCount, 0.02)
      for (let index = 0; index < boardCount; index += 1) {
        const centerY = infillBottom + slabHeight / 2 + index * (slabHeight + reveal)
        infill.push(
          ...createFenceCurveBlockParts(
            fence,
            startInsetT,
            endInsetT,
            centerY,
            slabHeight,
            boardDepth,
          ),
        )
      }
    }
  }

  // Top rail caps the boards.
  rail.push(
    ...createFenceCurveBlockParts(
      fence,
      startInsetT,
      endInsetT,
      baseY + baseHeight + verticalHeight + topRailHeight / 2,
      topRailHeight,
      railDepth,
    ),
  )

  const { postCount, postHeight, capHeight, capWidth, cap } = getHorizontalFencePosts(fence)
  for (let index = 0; index < postCount; index += 1) {
    const t = index / (postCount - 1)
    const frame = getFencePointAt(fence, t)
    posts.push({
      position: [frame.point.x, postHeight / 2, frame.point.y],
      rotationY: -frame.tangentAngle,
      scale: [postWidth, postHeight, postDepth],
    })
    if (cap !== 'none') {
      posts.push({
        position: [frame.point.x, postHeight + capHeight / 2, frame.point.y],
        rotationY: -frame.tangentAngle,
        scale: [capWidth, capHeight, capWidth],
        shape: cap === 'pyramid' ? 'pyramid' : 'box',
      })
    }
  }

  return { posts, infill, base, rail }
}

function createFenceParts(fence: FenceNode): FenceSlotParts {
  if (fence.style === 'horizontal') return createHorizontalFenceParts(fence)

  const posts: FencePart[] = []
  const infill: FencePart[] = []
  const base: FencePart[] = []
  const rail: FencePart[] = []
  const length = Math.max(getFenceCenterlineLength(fence), 0.01)
  const {
    panelDepth,
    clearance,
    isFloating,
    baseHeight,
    topRailHeight,
    verticalHeight,
    baseY,
    postWidth,
    spacing,
    edgeInset,
    railDepth,
  } = getFenceProfile(fence)
  const showInfill = fence.showInfill ?? true
  const effectiveBaseHeight = baseHeight
  const startInsetT = Math.min(0.499, edgeInset / length)
  const endInsetT = Math.max(0.501, 1 - edgeInset / length)

  if (!isFloating) {
    base.push(
      ...createFenceCurveBlockParts(
        fence,
        0,
        1,
        baseY + effectiveBaseHeight / 2,
        effectiveBaseHeight,
        panelDepth * 1.05,
      ),
    )

    base.push(
      ...createFenceCurveBlockParts(
        fence,
        0,
        1,
        baseY + effectiveBaseHeight + verticalHeight * 0.15,
        topRailHeight * 0.8,
        panelDepth * 0.35,
      ),
    )
  }

  const count = showInfill ? Math.max(2, Math.floor((length - edgeInset * 2) / spacing) + 1) : 2
  const verticalY = baseY + effectiveBaseHeight + verticalHeight / 2

  for (let index = 0; index < count; index += 1) {
    const t = count === 1 ? 0.5 : startInsetT + (endInsetT - startInsetT) * (index / (count - 1))
    const isEdgePost = index === 0 || index === count - 1
    const fullHeightPost = !showInfill || (isFloating && isEdgePost)
    const postHeight = fullHeightPost
      ? effectiveBaseHeight + verticalHeight + topRailHeight + clearance
      : verticalHeight
    const postY = fullHeightPost ? postHeight / 2 : verticalY

    // End posts are the structural `posts` slot; the intermediate verticals are
    // the `infill` slats (only present when showInfill adds them).
    const slatHalfT = Math.max(0.0005, postWidth / (2 * length))
    const slatStartT = Math.max(0, t - slatHalfT)
    const slatEndT = Math.min(1, t + slatHalfT)
    const slat = createFenceCurveBlockPart(
      fence,
      slatStartT,
      slatEndT,
      postY,
      postHeight,
      Math.max(panelDepth * 0.35 - 0.001, 0.011),
    )
    if (slat) {
      ;(isEdgePost ? posts : infill).push(slat)
    }
  }

  rail.push(
    ...createFenceCurveBlockParts(
      fence,
      0,
      1,
      baseY + effectiveBaseHeight + verticalHeight + topRailHeight / 2,
      topRailHeight,
      railDepth,
    ),
  )

  if (isFloating) {
    rail.push(
      ...createFenceCurveBlockParts(
        fence,
        0,
        1,
        baseY + effectiveBaseHeight + topRailHeight / 2,
        topRailHeight,
        railDepth,
      ),
    )
  }

  return { posts, infill, base, rail }
}

function mergeFenceParts(parts: FencePart[]): THREE.BufferGeometry {
  // An empty slot group (e.g. infill with showInfill off, or base on a floating
  // fence) must not reach mergeGeometries — it throws on an empty array. The
  // empty geometry has no position attribute, so the renderer skips its mesh.
  if (parts.length === 0) return new THREE.BufferGeometry()
  const geometries = parts.map(createFencePartGeometry)
  const merged = mergeGeometries(geometries, false) ?? new THREE.BufferGeometry()
  geometries.forEach((geometry) => {
    geometry.dispose()
  })
  const mergedUv = merged.getAttribute('uv')
  if (mergedUv) {
    merged.setAttribute('uv2', new THREE.Float32BufferAttribute(Array.from(mergedUv.array), 2))
  }
  merged.computeVertexNormals()
  return merged
}

/**
 * Geometry split by paint slot — posts, infill, base, rail — each a separate
 * merged BufferGeometry (empty ones included) so the fence renderer can give
 * each its own material + `userData.slotId`. Slots match the panel's build
 * options 1:1.
 */
export function generateFenceSlotGeometries(
  fence: FenceNode,
): Record<FenceSlotId, THREE.BufferGeometry> {
  const parts = createFenceParts(fence)
  return {
    posts: mergeFenceParts(parts.posts),
    infill: mergeFenceParts(parts.infill),
    base: mergeFenceParts(parts.base),
    rail: mergeFenceParts(parts.rail),
  }
}

export function generateFenceGeometry(fence: FenceNode) {
  const { posts, infill, base, rail } = createFenceParts(fence)
  return mergeFenceParts([...posts, ...infill, ...base, ...rail])
}

function updateFenceGeometry(fenceId: FenceNode['id']) {
  const node = useScene.getState().nodes[fenceId]
  if (node?.type !== 'fence') return

  const mesh = sceneRegistry.nodes.get(fenceId) as THREE.Mesh | undefined
  if (!mesh) return

  const newGeometry = generateFenceGeometry(node)
  mesh.geometry.dispose()
  mesh.geometry = newGeometry
  mesh.position.set(0, 0, 0)
  mesh.rotation.set(0, 0, 0)
}

export const FenceSystem = () => {
  const dirtyNodes = useScene((state) => state.dirtyNodes)
  const clearDirty = useScene((state) => state.clearDirty)

  useFrame(() => {
    if (dirtyNodes.size === 0) return

    const nodes = useScene.getState().nodes
    dirtyNodes.forEach((id) => {
      const node = nodes[id]
      if (node?.type !== 'fence') return
      updateFenceGeometry(id as FenceNode['id'])
      clearDirty(id as AnyNodeId)
    })
  }, 4)

  return null
}
