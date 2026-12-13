import {
  createSceneApi,
  type FloorplanAffordance,
  type FloorplanPoint,
  type ItemNode,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import { commitItemScale, uniformItemScale } from './scale'

export type ItemResizePayload = {
  axis: FloorplanPoint
  reach: number
}

export const itemResizeAffordance: FloorplanAffordance<ItemNode> = {
  start({ node, payload, initialPlanPoint, sceneApi }) {
    const { axis, reach } = payload as ItemResizePayload
    const initial = node.scale
    let scale = initial

    return {
      affectedIds: [node.id],
      apply({ planPoint }) {
        const travel =
          (planPoint[0] - initialPlanPoint[0]) * axis[0] +
          (planPoint[1] - initialPlanPoint[1]) * axis[1]
        scale = uniformItemScale(initial, travel / reach)
        useLiveNodeOverrides.getState().set(node.id, { scale })
      },
      canCommit: () => true,
      commit() {
        useLiveNodeOverrides.getState().clear(node.id)
        commitItemScale(node, scale, sceneApi ?? createSceneApi(useScene))
      },
    }
  },
}
