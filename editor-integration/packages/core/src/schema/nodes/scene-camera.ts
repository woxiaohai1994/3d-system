import { z } from 'zod'
import { BaseNode, nodeType, objectId } from '../base'

const vector = z.tuple([z.number(), z.number(), z.number()])
export const SceneCameraNode = BaseNode.extend({
  id: objectId('scene-camera'),
  type: nodeType('scene-camera'),
  position: vector.default([0, 1.6, 5]),
  rotation: vector.default([0, 0, 0]),
  orbitDistance: z.number().positive().default(20),
  projection: z.enum(['perspective', 'orthographic']).default('perspective'),
  orthographicHeight: z.number().positive().default(20),
}).strict()
export type SceneCameraNode = z.infer<typeof SceneCameraNode>
