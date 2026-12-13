import {
  DEFAULT_WALL_THICKNESS,
  detectSpacesForLevel,
  pointInPolygon,
  type SlabNode,
  type SpaceBoundaryFace,
  unionPolygons,
  type WallNode,
} from '@pascal-app/core'
import { Box3, type Camera, Frustum, Matrix4, type Mesh, Ray, Vector3 } from 'three'
import { getSceneHiddenReasons } from '../../lib/scene-visibility'
import { touchingRoomWalls } from './wall-cutaway-contacts'
import { getUncutWallGeometry, type WallCutawaySpan } from './wall-cutaway-sections'

export type CutawayWall = { node: WallNode; mesh: Mesh; matrix: Matrix4; normal: Vector3 }
type WallPart = { id: string; span: WallCutawaySpan }
type BoundaryUse = { boundary: SpaceBoundaryFace; region: Region }
type Region = {
  levelId: string
  polygon: [number, number][]
  bounds: Box3
  wallIds: Set<string>
  floorsWithOpenings?: SlabNode[]
}
type Solid = {
  id: string
  group: string
  wall: CutawayWall
  inverse: Matrix4
  box: Box3
  worldBox: Box3
  span?: WallCutawaySpan
}
type RoomView = {
  orthographic: boolean
  frustum: Frustum
  position: Vector3
  direction: Vector3
  frame: Matrix4
  height: number
  centerY: number
  grid: number
}

// Separate entry/exit thresholds prevent a side wall flickering during an orbit.
export const CUTAWAY_HIDE_COVERAGE = 0.12
export const CUTAWAY_KEEP_COVERAGE = 0.08
const GRID = 16
const NO_FLOORS: SlabNode[] = []

function openFloorBoundaries(polygon: [number, number][], walls: WallNode[]): SpaceBoundaryFace[] {
  const faces: SpaceBoundaryFace[] = []
  for (const wall of walls) {
    if (wall.curveOffset || (wall.frontSide === 'interior' && wall.backSide === 'interior'))
      continue
    const dx = wall.end[0] - wall.start[0],
      dz = wall.end[1] - wall.start[1]
    const length = Math.hypot(dx, dz)
    if (!length) continue
    const radius = (wall.thickness ?? DEFAULT_WALL_THICKNESS) / 2 + 1e-6
    const distance = ([x, z]: [number, number]) =>
      ((x - wall.start[0]) * dz - (z - wall.start[1]) * dx) / length
    const along = ([x, z]: [number, number]) =>
      ((x - wall.start[0]) * dx + (z - wall.start[1]) * dz) / length
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!,
        b = polygon[(i + 1) % polygon.length]!
      const da = distance(a),
        db = distance(b)
      // The slab edge may meet either skin of the wall rather than its centerline.
      if (Math.abs(da - db) > 1e-5 || Math.abs(da) > radius) continue
      const start = along(a),
        end = along(b)
      if (Math.min(length, Math.max(start, end)) - Math.max(0, Math.min(start, end)) <= 1e-6)
        continue
      faces.push({ wallId: wall.id, face: start < end ? 'front' : 'back', points: [a, b] })
    }
  }
  return faces
}

function authoredFrame(wall: CutawayWall): Matrix4 {
  const { start, end } = wall.node
  return new Matrix4()
    .makeRotationY(-Math.atan2(end[1] - start[1], end[0] - start[0]))
    .setPosition(start[0], 0, start[1])
}

export class WallCutawayOcclusion {
  private signature = ''
  private floors = NO_FLOORS
  private regions: Region[] = []
  private facadeIds = new Set<string>()
  private mixedWalls = new Map<string, WallPart[]>()
  readonly hiddenSpans = new Map<string, WallCutawaySpan[]>()
  private hidden = new Set<string>()
  private ray = new Ray()
  private localRay = new Ray()
  private hit = new Vector3()
  private a = new Vector3()
  private b = new Vector3()
  private c = new Vector3()

  private classifyWall(
    node: WallNode,
    uses: BoundaryUse[],
    contacts: [[number, number], [number, number]][],
  ): void {
    if (node.curveOffset) {
      if (uses.every(({ boundary }) => boundary.face === uses[0]!.boundary.face))
        this.facadeIds.add(node.id)
      return
    }
    const dx = node.end[0] - node.start[0],
      dz = node.end[1] - node.start[1]
    const length = Math.hypot(dx, dz)
    if (length === 0) return
    const along = ([x, z]: [number, number]) =>
      Math.max(0, Math.min(length, ((x - node.start[0]) * dx + (z - node.start[1]) * dz) / length))
    const interval = (a: [number, number], b: [number, number]): WallCutawaySpan => {
      const x = along(a),
        y = along(b)
      return [Math.min(x, y), Math.max(x, y)]
    }
    const boundaries = uses.map(({ boundary: { points, face }, region }) => ({
      span: interval(points[0]!, points[points.length - 1]!),
      face,
      region,
    }))
    const shared = contacts.map(([a, b]) => interval(a, b))
    const ends = [
      ...new Set([0, length, ...boundaries.flatMap((b) => b.span), ...shared.flat()]),
    ].sort((a, b) => a - b)
    const exterior: WallPart[] = []
    let exteriorLength = 0
    for (let i = 1; i < ends.length; i++) {
      const lo = ends[i - 1]!,
        hi = ends[i]!
      if (hi - lo <= 1e-6) continue
      const mid = (lo + hi) / 2
      const contains = ([from, to]: WallCutawaySpan) => from < mid && mid < to
      if (shared.some(contains)) continue
      const adjacent = boundaries.filter((b) => contains(b.span))
      const first = adjacent[0]
      if (!first || adjacent.some((b) => b.face !== first.face)) continue
      const id = `${node.id}:${lo}:${hi}`
      for (const { region } of adjacent) region.wallIds.add(id)
      exterior.push({ id, span: [lo, hi] })
      exteriorLength += hi - lo
    }
    if (!exterior.length) return
    if (
      exteriorLength >= length - 1e-6 &&
      boundaries.every((b) => b.face === boundaries[0]!.face)
    ) {
      this.facadeIds.add(node.id)
      return
    }
    this.mixedWalls.set(node.id, exterior)
    for (const part of exterior) this.facadeIds.add(part.id)
  }

  clear(): void {
    this.signature = ''
    this.floors = NO_FLOORS
    this.regions = []
    this.facadeIds.clear()
    this.mixedWalls.clear()
    this.hiddenSpans.clear()
    this.hidden.clear()
  }

  resolve(camera: Camera, walls: CutawayWall[], focus?: Vector3, floors = NO_FLOORS): Set<string> {
    this.hiddenSpans.clear()
    const signature = JSON.stringify(
      walls.map(({ node }) => [
        node.id,
        node.parentId,
        node.start,
        node.end,
        node.curveOffset,
        node.thickness,
        node.frontSide,
        node.backSide,
        node.visible,
      ]),
    )
    if (signature !== this.signature || floors !== this.floors) {
      this.signature = signature
      this.floors = floors
      const levels = new Map<string, WallNode[]>()
      for (const { node } of walls) {
        if (!node.visible) continue
        const key = node.parentId ?? ''
        const list = levels.get(key) ?? []
        list.push(node)
        levels.set(key, list)
      }
      this.regions = []
      this.facadeIds.clear()
      this.mixedWalls.clear()
      for (const [levelId, nodes] of levels) {
        const levelRegions: Region[] = []
        const uses = new Map<string, BoundaryUse[]>()
        const rooms = detectSpacesForLevel(levelId, nodes).spaces
        // A floating deck can overlap a wall in plan without defining the room below it.
        const levelFloors = rooms.length
          ? []
          : floors.filter(
              (floor) =>
                floor.parentId === levelId &&
                floor.visible &&
                !floor.recessed &&
                (floor.elevation ?? 0.05) - (floor.thickness ?? 0.05) <= 0.01,
            )
        const floorsWithOpenings = levelFloors.some((floor) => floor.holes?.length)
          ? levelFloors
          : undefined
        const spaces = rooms.length
          ? rooms
          : unionPolygons(levelFloors.map((floor) => floor.polygon)).map((polygon) => {
              const boundaryFaces = openFloorBoundaries(polygon, nodes)
              return { polygon, boundaryFaces, wallIds: boundaryFaces.map((face) => face.wallId) }
            })
        for (const { polygon, boundaryFaces, wallIds } of spaces) {
          const bounds = new Box3()
          for (const [x, z] of polygon) bounds.expandByPoint(new Vector3(x, 0, z))
          const region = {
            levelId,
            polygon,
            bounds,
            wallIds: new Set<string>(wallIds),
            floorsWithOpenings,
          }
          levelRegions.push(region)
          for (const boundary of boundaryFaces) {
            const list = uses.get(boundary.wallId) ?? []
            list.push({ boundary, region })
            uses.set(boundary.wallId, list)
          }
        }
        const contacts = touchingRoomWalls(nodes, uses)
        for (const node of nodes) {
          const boundaries = uses.get(node.id)
          if (boundaries) this.classifyWall(node, boundaries, contacts.get(node.id) ?? [])
        }
        // Disconnected inner loops have only one recorded room face even though both sides are indoors.
        for (const region of levelRegions) {
          if (
            levelRegions.some(
              (outer) =>
                outer !== region &&
                outer.bounds.containsBox(region.bounds) &&
                region.polygon.every(([x, z]) => pointInPolygon(x, z, outer.polygon)),
            )
          ) {
            for (const id of region.wallIds) this.facadeIds.delete(id)
          }
        }
        this.regions.push(...levelRegions)
      }
    }
    const solids = this.solids(walls)
    const visibleLevels = new Set(solids.map(({ wall }) => wall.node.parentId ?? ''))
    const frames = new Map<string, Matrix4>()
    for (const wall of walls) {
      const key = wall.node.parentId ?? ''
      if (!frames.has(key))
        frames.set(key, wall.matrix.clone().multiply(authoredFrame(wall).invert()))
    }
    const position = camera.getWorldPosition(new Vector3())
    const direction = camera.getWorldDirection(new Vector3())
    let levelId: string | undefined
    let nearest = Infinity
    for (const candidate of this.regions) {
      if (!visibleLevels.has(candidate.levelId)) continue
      const frame = frames.get(candidate.levelId)!
      const local = (focus ?? position).clone().applyMatrix4(frame.clone().invert())
      const contained = focus && pointInPolygon(local.x, local.z, candidate.polygon)
      let distance = Infinity
      for (const [x, z] of candidate.polygon) {
        const point = new Vector3(x, 1, z).applyMatrix4(frame)
        const delta = point.sub(position)
        const forward = delta.dot(direction)
        if (forward <= 0) continue
        const score = focus
          ? point.add(position).distanceToSquared(focus)
          : delta.addScaledVector(direction, -forward).lengthSq()
        distance = Math.min(distance, score)
      }
      if (contained) distance = Math.abs(local.y - 1) * 0.01
      if (distance < nearest) {
        nearest = distance
        levelId = candidate.levelId
      }
    }
    if (levelId === undefined) {
      this.hidden = new Set()
      return this.hidden
    }
    const frame = frames.get(levelId)!
    const localFocus = focus?.clone().applyMatrix4(frame.clone().invert())
    const levelSolids = solids.filter(({ wall }) => (wall.node.parentId ?? '') === levelId)
    const heights = levelSolids
      .map(({ box }) => box.max.y)
      .filter((y) => y > 0.2)
      .sort((a, b) => a - b)
    const height = heights[Math.floor(heights.length / 2)] ?? 2.8
    const centerY = Math.max(height * 0.2, Math.min(height * 0.7, localFocus?.y ?? height * 0.45))
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    const visibleRegions = this.regions.filter((region) => {
      if (region.levelId !== levelId) return false
      const bounds = region.bounds.clone()
      bounds.min.y = centerY - height * 0.15
      bounds.max.y = centerY + height * 0.15
      return frustum.intersectsBox(bounds.applyMatrix4(frame))
    })
    const groups = new Set<string>()
    const groupById = new Map(levelSolids.map(({ id, group }) => [id, group]))
    const grid = Math.max(8, Math.ceil(GRID / Math.sqrt(Math.max(1, visibleRegions.length))))
    const view = {
      orthographic: 'isOrthographicCamera' in camera,
      frustum,
      position,
      direction,
      frame,
      height,
      centerY,
      grid,
    }
    for (const region of visibleRegions) {
      const facades = new Set<string>()
      for (const id of region.wallIds) {
        const group = groupById.get(id)
        if (group && this.facadeIds.has(id)) facades.add(group)
      }
      if (facades.size === 0) continue
      for (const group of this.resolveRoom(region, facades, solids, view)) groups.add(group)
    }
    this.hidden = groups
    const wholeWalls = new Set<string>()
    for (const { group, wall, span } of solids) {
      if (!groups.has(group)) continue
      if (!span) wholeWalls.add(wall.node.id)
      else {
        const ranges = this.hiddenSpans.get(wall.node.id) ?? []
        const last = ranges[ranges.length - 1]
        if (last && span[0] <= last[1] + 1e-6) ranges[ranges.length - 1] = [last[0], span[1]]
        else ranges.push(span)
        this.hiddenSpans.set(wall.node.id, ranges)
      }
    }
    return wholeWalls
  }

  private resolveRoom(
    region: Region,
    facades: Set<string>,
    solids: Solid[],
    { orthographic, frustum, position, direction, frame, height, centerY, grid }: RoomView,
  ): Set<string> {
    const roomBounds = region.bounds
    const size = roomBounds.getSize(new Vector3())
    const nearPlane = frustum.planes[5]!
    const nearDepth = -nearPlane.distanceToPoint(position)
    const sampleHeights = [centerY - height * 0.15, centerY, centerY + height * 0.15]
    // Every sample ray stays inside this volume; distant floors/rooms need no ray tests.
    const volume = new Box3().expandByPoint(position)
    for (const x of [roomBounds.min.x, roomBounds.max.x]) {
      for (const z of [roomBounds.min.z, roomBounds.max.z]) {
        for (const y of [centerY - height * 0.15, centerY + height * 0.15]) {
          const point = new Vector3(x, y, z).applyMatrix4(frame)
          volume.expandByPoint(point)
          if (orthographic) {
            volume.expandByPoint(
              point.addScaledVector(direction, -nearPlane.distanceToPoint(point)),
            )
          }
        }
      }
    }
    const candidates = solids.filter(
      ({ worldBox }) => worldBox.intersectsBox(volume) && frustum.intersectsBox(worldBox),
    )
    const exteriors = candidates.filter(({ group }) => facades.has(group))
    if (exteriors.length === 0) return new Set()
    const blockers = candidates.filter(({ group }) => !facades.has(group))
    const samples: { weight: number; hits: string[] }[] = []
    const point = new Vector3()
    const hits: { group: string; distance: number }[] = []
    let total = 0
    for (let x = 0; x < grid; x++) {
      for (let z = 0; z < grid; z++) {
        const px = roomBounds.min.x + ((x + 0.5) / grid) * size.x
        const pz = roomBounds.min.z + ((z + 0.5) / grid) * size.z
        if (!pointInPolygon(px, pz, region.polygon)) continue
        if (
          region.floorsWithOpenings &&
          !region.floorsWithOpenings.some(
            (floor) =>
              pointInPolygon(px, pz, floor.polygon) &&
              !floor.holes?.some((hole) => pointInPolygon(px, pz, hole)),
          )
        )
          continue
        for (const y of sampleHeights) {
          point.set(px, y, pz).applyMatrix4(frame)
          if (!frustum.containsPoint(point)) continue
          let weight = 1
          let limit: number
          if (orthographic) {
            this.ray.direction.copy(direction)
            limit = nearPlane.distanceToPoint(point)
            this.ray.origin.copy(point).addScaledVector(direction, -limit)
          } else {
            this.ray.direction.subVectors(point, position)
            const distance = this.ray.direction.length()
            this.ray.direction.divideScalar(distance)
            const start = nearDepth / nearPlane.normal.dot(this.ray.direction)
            this.ray.origin.copy(position).addScaledVector(this.ray.direction, start)
            limit = distance - start
            weight = 1 / Math.max(1, distance * distance)
          }
          total += weight
          hits.length = 0
          for (const solid of exteriors) {
            const hitDistance = this.intersection(solid)
            if (hitDistance !== null && hitDistance < limit - 0.05)
              hits.push({ group: solid.group, distance: hitDistance })
          }
          if (hits.length === 0) continue
          hits.sort((a, b) => a.distance - b.distance)
          // Only the facades before the nearest retained wall can ever receive this vote.
          let stop = Infinity
          for (const solid of blockers) {
            const distance = this.intersection(solid)
            if (distance !== null && distance < stop) stop = distance
            if (stop <= hits[0]!.distance) break
          }
          if (hits[0]!.distance < stop) {
            samples.push({
              weight,
              hits: hits.filter((hit) => hit.distance < stop).map((hit) => hit.group),
            })
          }
        }
      }
    }
    const groups = new Set<string>()
    while (total > 0) {
      const scores = new Map<string, number>()
      for (const sample of samples) {
        const blocker = sample.hits.find((id) => !groups.has(id))
        if (blocker) scores.set(blocker, (scores.get(blocker) ?? 0) + sample.weight)
      }
      let best: string | undefined
      let coverage = 0
      for (const [id, score] of scores) {
        const threshold = this.hidden.has(id) ? CUTAWAY_KEEP_COVERAGE : CUTAWAY_HIDE_COVERAGE
        if (score / total >= threshold && score > coverage) {
          best = id
          coverage = score
        }
      }
      if (!best) break
      groups.add(best)
    }
    return groups
  }

  private solids(walls: CutawayWall[]): Solid[] {
    const solids: Solid[] = []
    for (const wall of walls) {
      let visible = wall.node.visible
      for (let parent = wall.mesh.parent; parent; parent = parent.parent) visible &&= parent.visible
      if (
        !visible ||
        getSceneHiddenReasons(wall.mesh).some(
          (reason) => reason === 'isolated' || reason === 'shadow-only',
        )
      )
        continue
      const geometry =
        (wall.mesh.getObjectByName('collision-mesh') as Mesh | undefined)?.geometry ??
        getUncutWallGeometry(wall.mesh)
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) continue
      const solid = {
        id: wall.node.id,
        group: wall.node.id,
        wall,
        inverse: wall.matrix.clone().invert(),
        box: geometry.boundingBox,
        worldBox: geometry.boundingBox.clone().applyMatrix4(wall.matrix),
      }
      const parts = this.mixedWalls.get(solid.id)
      if (!parts) solids.push(solid)
      else {
        let cursor = solid.box.min.x
        const append = (id: string, from: number, to: number, span?: WallCutawaySpan) => {
          const box = solid.box.clone()
          box.min.x = Math.max(box.min.x, from)
          box.max.x = Math.min(box.max.x, to)
          if (box.max.x <= box.min.x) return
          solids.push({
            ...solid,
            id,
            group: id,
            box,
            worldBox: box.clone().applyMatrix4(wall.matrix),
            span,
          })
        }
        const length = Math.hypot(
          wall.node.end[0] - wall.node.start[0],
          wall.node.end[1] - wall.node.start[1],
        )
        for (const part of parts) {
          const from = part.span[0] < 1e-6 ? solid.box.min.x : part.span[0]
          const to = part.span[1] > length - 1e-6 ? solid.box.max.x : part.span[1]
          if (cursor < from) append(solid.id, cursor, from)
          append(part.id, from, to, [
            part.span[0] < 1e-6 ? -Infinity : from,
            part.span[1] > length - 1e-6 ? Infinity : to,
          ])
          cursor = to
        }
        if (cursor < solid.box.max.x) append(solid.id, cursor, solid.box.max.x)
      }
    }
    // Joined collinear wall nodes represent one facade and must disappear together.
    const endpoints = new Map<string, Solid[]>()
    const parents = new Map(solids.map((solid) => [solid.id, solid.id]))
    const root = (id: string): string => {
      const parent = parents.get(id)!
      if (parent === id) return id
      const result = root(parent)
      parents.set(id, result)
      return result
    }
    for (const solid of solids) {
      if (!this.facadeIds.has(solid.id) || solid.wall.node.curveOffset) continue
      const { node, matrix } = solid.wall
      const length = Math.hypot(node.end[0] - node.start[0], node.end[1] - node.start[1])
      const [from, to] = solid.span ?? [0, length]
      for (const x of [Math.max(0, from), Math.min(length, to)]) {
        const point = new Vector3(x, 0, 0).applyMatrix4(matrix)
        const key = `${node.parentId}:${point.x.toFixed(3)}:${point.y.toFixed(3)}:${point.z.toFixed(3)}`
        const joined = endpoints.get(key) ?? []
        for (const other of joined) {
          if (Math.abs(solid.wall.normal.dot(other.wall.normal)) > 0.999)
            parents.set(root(solid.id), root(other.id))
        }
        joined.push(solid)
        endpoints.set(key, joined)
      }
    }
    for (const solid of solids) solid.group = root(solid.id)
    return solids
  }

  private intersection(solid: Solid): number | null {
    this.localRay.copy(this.ray).applyMatrix4(solid.inverse)
    if (!this.localRay.intersectBox(solid.box, this.hit)) return null
    if (solid.wall.node.curveOffset) {
      const mesh = solid.wall.mesh.getObjectByName('collision-mesh') as Mesh | undefined
      const geometry = mesh?.geometry ?? solid.wall.mesh.geometry
      const positions = geometry.getAttribute('position')
      const index = geometry.index
      let distance = Infinity
      for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
        this.a.fromBufferAttribute(positions, index ? index.getX(i) : i)
        this.b.fromBufferAttribute(positions, index ? index.getX(i + 1) : i + 1)
        this.c.fromBufferAttribute(positions, index ? index.getX(i + 2) : i + 2)
        if (this.localRay.intersectTriangle(this.a, this.b, this.c, false, this.hit))
          distance = Math.min(
            distance,
            this.hit.applyMatrix4(solid.wall.matrix).distanceTo(this.ray.origin),
          )
      }
      return Number.isFinite(distance) ? distance : null
    }
    return this.hit.applyMatrix4(solid.wall.matrix).distanceTo(this.ray.origin)
  }
}
