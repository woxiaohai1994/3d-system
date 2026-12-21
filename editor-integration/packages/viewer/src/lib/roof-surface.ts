import type { AnyNode, RoofSegmentNode, RoofSurfaceEntry } from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { Box3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { generateRoofSegmentGeometry } from '../systems/roof/roof-system'
import { createBoundedSurfaceProximityQuery } from './surface-query'

const material = new MeshBasicMaterial({ side: DoubleSide })
const surfaces = new WeakMap<RoofSegmentNode, Mesh>()

// The merged render mesh may still represent a previous pose during a refit.
// Use each unmerged shell for contact and keep parent transforms out of its cache.
export function roofSegmentSurface(segment: RoofSegmentNode) {
  let mesh = surfaces.get(segment)
  if (!mesh) {
    mesh = new Mesh(generateRoofSegmentGeometry(segment), material)
    surfaces.set(segment, mesh)
  }
  return mesh
}

export function roofSurfaceMatrix(frame: ReturnType<typeof nodeLevelFrame>, elevationOffset = 0) {
  const [x, y, z] = frame.position
  return new Matrix4()
    .makeBasis(...(frame.axes.map((a) => new Vector3(...a)) as [Vector3, Vector3, Vector3]))
    .setPosition(x, y + elevationOffset, z)
}

function roofBounds(segment: RoofSegmentNode, matrix: Matrix4) {
  // Curved and custom decks can extend past their design rectangle.
  if (
    segment.arc ||
    segment.shedFootprintPieces?.length ||
    segment.shedInsetEndPanels ||
    segment.shedSideInfillSpan ||
    segment.shedSideInfillMinX != null ||
    segment.shedSideInfillMaxX != null ||
    segment.roofType === 'conical'
  )
    return
  const pad =
    segment.overhang +
    segment.wallThickness +
    segment.deckThickness +
    segment.shingleThickness +
    (segment.dutchGabletRake ?? 0)
  const x = segment.width / 2 + pad,
    z = segment.depth / 2 + pad
  const box = new Box3(new Vector3(-x, 0, -z), new Vector3(x, 0, z)).applyMatrix4(matrix)
  box.min.y = -Infinity
  box.max.y = Infinity
  return box
}

export function createRoofSurfaceProximityQuery(
  entries: readonly RoofSurfaceEntry[],
  nodes: Readonly<Record<string, AnyNode>>,
) {
  const targets = entries.map(({ segment, elevationOffset }) => {
    const matrix = roofSurfaceMatrix(nodeLevelFrame(segment.id, nodes), elevationOffset)
    let object: Mesh | undefined
    return {
      id: segment.id,
      coarseBounds: roofBounds(segment, matrix),
      get object() {
        if (!object) {
          object = new Mesh(roofSegmentSurface(segment).geometry, material)
          object.matrixAutoUpdate = false
          object.matrix.copy(matrix)
          object.updateMatrixWorld(true)
        }
        return object
      },
    }
  })
  return createBoundedSurfaceProximityQuery(targets)
}
