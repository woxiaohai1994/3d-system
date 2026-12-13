export type DesignPlan = {
  migrated?: boolean
  summary: string
  rooms: string[]
  tools: string[]
  moveExisting: boolean
  removeIds: string[]
  goals: { roomId: string; purpose: string; quantity: number; required: boolean }[]
}
const strings = { type: 'array', items: { type: 'string' } }
export const designPlanTool = {
  name: 'set_edit_scope',
  description:
    'Describe the affected scene objects before native plan review. Specify real room IDs (empty for whole scene). For a room the plan will create with add_zone, use new:<exact zone name> until the editor returns the created ID. Specify individual tool names without batch_operations, permitted existing-item moves and exact removal IDs. Include total counts, counting existing furniture. Include move_item to adjust newly placed furniture and update_zone if the design requires boundary corrections. Keep moveExisting false unless the user requests moving existing furniture. Never expand the user request.',
  parameters: {
    type: 'object',
    required: ['summary', 'rooms', 'tools', 'moveExisting', 'removeIds', 'goals'],
    properties: {
      summary: { type: 'string' },
      rooms: strings,
      tools: strings,
      moveExisting: { type: 'boolean' },
      removeIds: strings,
      goals: {
        type: 'array',
        items: {
          type: 'object',
          required: ['roomId', 'purpose', 'quantity', 'required'],
          properties: {
            roomId: { type: 'string' },
            purpose: {
              type: 'string',
              description:
                'One exact asset catalog ID, e.g. dresser. For alternatives choose one matching ID; for multiple required items use separate goals. Put placement and style notes in summary.',
            },
            quantity: { type: 'integer' },
            required: { type: 'boolean' },
          },
        },
      },
    },
  },
}
