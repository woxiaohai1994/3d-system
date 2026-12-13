import { roomAt } from './room-progress'
import { serializeSceneContext } from './ai-scene-serializer'
import type { AIToolCall, ValidatedOperation } from './types'

export function groupPlacementResults(
  ops: ValidatedOperation[],
  calls: AIToolCall[],
): ValidatedOperation[] {
  if (!ops.some((op) => op.status === 'invalid')) return ops
  const inputs = calls.flatMap((c) =>
    c.tool === 'batch_operations'
      ? c.operations.map((o) => o as Record<string, unknown>)
      : [c as unknown as Record<string, unknown>],
  )
  const independent = inputs.length === ops.length && ops.every((op) => op.type === 'add_item')
  const groups = ops.map((_, i) => {
    if (!independent) return 'structure'
    const op = inputs[i]!
    if (op.groupId) return 'explicit:' + op.groupId
    const placed = ops[i]!
    if (placed.type === 'add_item' && /dining[- ](table|chair)/i.test(String(op.catalogSlug))) {
      const ctx = serializeSceneContext(placed.levelId)
      return 'dining:' + ctx.levelId + ':' + roomAt(ctx, placed.position)
    }
    return 'single:' + i
  })
  const failed = new Set(ops.flatMap((op, i) => (op.status === 'invalid' ? [groups[i]] : [])))
  return ops.map((op, i) =>
    op.status !== 'invalid' && failed.has(groups[i])
      ? { ...op, status: 'invalid', errorReason: '同组待处理：组合中的其他操作未通过校验。' }
      : op,
  )
}
