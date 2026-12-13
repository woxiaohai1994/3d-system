import { type AnyNodeDefinition, type ChimneyNode, RoofSegmentNode } from '@pascal-app/core'
import { THUMBNAIL_EXTENSION } from '@pascal-app/editor/thumbnails'
import {
  buildDoorPreviewMesh,
  buildWindowPreviewMesh,
  generateRoofSegmentGeometry,
} from '@pascal-app/viewer'
import { type BufferGeometry, Group, Mesh, MeshBasicMaterial, type Object3D } from 'three'
import { buildBoxVentGeometry } from '../box-vent/geometry'
import { buildChimneyGeometry } from '../chimney/geometry'
import { buildCupolaGeometry } from '../cupola/geometry'
import { buildDormerGhostGeometry } from '../dormer/geometry'
import { buildDownspoutGeometry } from '../downspout/geometry'
import { buildEyebrowVentGeometry } from '../eyebrow-vent/geometry'
import { buildRidgeVentGeometry } from '../ridge-vent/geometry'
import { buildSolarPanelGeometry } from '../solar-panel/geometry'
import { buildTurbineVentGeometry } from '../turbine-vent/geometry'

const neutral = new MeshBasicMaterial()
function chimney(node: ChimneyNode) {
  const group = new Group()
  for (const part of Object.values(buildChimneyGeometry(node, RoofSegmentNode.parse({})))) {
    if (part) group.add(new Mesh(part, neutral))
  }
  return group
}

// These custom renderers predate def.geometry. Reuse their own placement geometry.
export const builders = {
  door: buildDoorPreviewMesh,
  window: buildWindowPreviewMesh,
  roofSegment: generateRoofSegmentGeometry,
  boxVent: buildBoxVentGeometry,
  cupola: buildCupolaGeometry,
  chimney,
  dormer: buildDormerGhostGeometry,
  downspout: buildDownspoutGeometry,
  eyebrowVent: buildEyebrowVentGeometry,
  ridgeVent: buildRidgeVentGeometry,
  solarPanel: buildSolarPanelGeometry,
  turbineVent: buildTurbineVentGeometry,
}
export function withPreview<N>(
  definition: Pick<AnyNodeDefinition, 'kind' | 'schema' | 'extensions'>,
  build: (node: N) => Object3D | BufferGeometry | null,
): AnyNodeDefinition {
  return {
    ...definition,
    extensions: { ...definition.extensions, [THUMBNAIL_EXTENSION]: { build } },
  } as unknown as AnyNodeDefinition
}
