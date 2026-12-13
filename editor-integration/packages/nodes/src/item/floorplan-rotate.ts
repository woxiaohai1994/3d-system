import {
  DEFAULT_ANGLE_STEP,
  type FloorplanAffordance,
  type FloorplanPoint,
  type ItemNode,
  useLiveNodeOverrides,
} from '@pascal-app/core'
import { clearItemRotationPreview, commitItemRotation } from '@pascal-app/editor'
import { rotateAffordanceDelta } from '../shared/rotate-affordance'

export type ItemRotationPayload = { center: FloorplanPoint; initialHeading: number }

export function rotateItemYaw(
  [x, y, z]: ItemNode['rotation'],
  delta: number,
): ItemNode['rotation'] {
  return [x, y - delta, z]
}

export const itemRotateAffordance: FloorplanAffordance<ItemNode> = {
  start({ node, initialPlanPoint, payload }) {
    const { center, initialHeading } = payload as ItemRotationPayload
    const initialAngle = Math.atan2(
      initialPlanPoint[1] - center[1],
      initialPlanPoint[0] - center[0],
    )
    let rotation = node.rotation
    let heading = initialHeading
    let delta = 0
    return {
      affectedIds: [node.id],
      apply({ planPoint, modifiers }) {
        const sweep = rotateAffordanceDelta({
          center,
          initialAngle,
          planPoint,
          free: true,
        })
        const freeHeading = initialHeading - sweep
        heading = modifiers.shiftKey
          ? Math.round(freeHeading / DEFAULT_ANGLE_STEP) * DEFAULT_ANGLE_STEP
          : freeHeading
        delta = modifiers.shiftKey ? initialHeading - heading : sweep
        rotation = rotateItemYaw(node.rotation, delta)
        useLiveNodeOverrides.getState().set(node.id, { rotation })
      },
      rotationReadout: () => ({ delta, heading }),
      canCommit: () => true,
      commit() {
        commitItemRotation(node.id, rotation)
        clearItemRotationPreview(node.id)
      },
    }
  },
}
