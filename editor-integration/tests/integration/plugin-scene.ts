import type { AnyNode, AnyNodeId } from '@pascal-app/core'
import { isStringLight, type StringLightNode } from '../../../string-lights-plugin/src/schema'

// Core's static union only contains built-ins. Runtime scenes also contain
// registered plugin nodes, including after cloning and undo.
export function sceneNode(
  nodes: Readonly<Record<string, AnyNode | StringLightNode>>,
  id: string,
): AnyNode | StringLightNode | undefined {
  return nodes[id]
}
export function lightsIn(nodes: readonly unknown[]) {
  return nodes.filter(isStringLight)
}
export function lightId(id: StringLightNode['id']) {
  return id as string as AnyNodeId
}
