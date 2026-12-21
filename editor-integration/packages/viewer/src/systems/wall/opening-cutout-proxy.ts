import {
  type AnyNodeId,
  DEFAULT_WALL_THICKNESS,
  getEffectiveOpeningShape,
  getWallThickness,
  useScene,
} from '@pascal-app/core'
import { BoxGeometry, ExtrudeGeometry, Mesh } from 'three'
import {
  buildOpeningCutoutShape,
  getOpeningCutoutProxyDepth,
  type OpeningCutoutNode,
} from './opening-cutout-geometry'

// The invisible proxy is shared by selection and painting on both faces.
// The wall cut and the actual fixture use the same effective opening profile.
export function syncOpeningCutout(node: OpeningCutoutNode, mesh: Mesh) {
  let cutout = mesh.getObjectByName('cutout') as Mesh | undefined
  if (!cutout) {
    cutout = new Mesh()
    cutout.name = 'cutout'
    mesh.add(cutout)
  }
  cutout.geometry.dispose()
  const wall = node.parentId ? useScene.getState().nodes[node.parentId as AnyNodeId] : undefined
  const depth = getOpeningCutoutProxyDepth(
    wall?.type === 'wall' ? getWallThickness(wall) : DEFAULT_WALL_THICKNESS,
  )
  const { width, height } = node
  if (getEffectiveOpeningShape(node) === 'rectangle')
    cutout.geometry = new BoxGeometry(width, height, depth)
  else {
    const shape = buildOpeningCutoutShape(node, {
      left: -width / 2,
      right: width / 2,
      bottom: -height / 2,
      top: height / 2,
    })
    cutout.geometry = new ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 24,
    }).translate(0, 0, -depth / 2)
  }
  cutout.visible = false
}
