import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useAIChat } from './ai-chat-store'
import { buildToolResult, validateAllToolCalls } from './ai-mutation-executor'
import {
  applyGhostPreview,
  clearGhostPreview,
  confirmGhostPreview,
  useAIPreview,
} from './ai-preview-manager'
import { executeRoomPresetToolCalls, isRoomPresetToolCall } from './ai-room-preset-executor'
import { invalidateSceneCache, serializeSceneContext } from './ai-scene-serializer'
import { captureScreenshot } from './capture'
import { placementScope, unchangedPlacementScope } from './placement-scope'
import { parseToolCall } from './ai-stream-client'
import type { DesignPlan } from './design-plan'
import { groupPlacementResults } from './placement-groups'
import {
  guardContinuation,
  purpose,
  recordReceipt,
  roomAt,
  roomTool,
  skipCommitted,
  trackPlacementGoals,
} from './room-progress'
import { getAIRuntime, getRoomPresetProvider } from './runtime'
import { fullToolNames, validateToolArguments } from './tool-validation'
import type { AIToolCall, ValidatedOperation } from './types'

type Receipt = {
  kind: 'committed' | 'checking'
  value?: unknown
  changes?: { id: AnyNodeId; after: string; created?: boolean }[]
}
export type Task = {
  metrics?: { startedAt: number; firstPreviewMs?: number; steps: number; tokens: number }
  bindFirstZone?: string
  previous?: {
    plan: DesignPlan
    approved: string
    taskId: string
    created: string[]
    receipts: Record<string, Receipt>
    lastInput: string
  }
  session: string
  root?: string
  native: boolean
  status: 'discuss' | 'running' | 'paused' | 'done'
  plan?: DesignPlan
  approved?: string
  presented?: string
  taskId: string
  created: string[]
  receipts: Record<string, Receipt>
  lastInput: string
}
export function assistant(text: string, calls?: AIToolCall[]) {
  const chat = useAIChat.getState()
  useAIChat.setState({ streamingContent: text })
  return chat.finishStreaming(calls)
}
function permission(plan: DesignPlan, task: Task, op: ValidatedOperation) {
  if (!plan.tools.includes(op.type))
    return `方案中没有 ${op.type}。已批准动作：${plan.tools.join('、')}。请先核对是否需要修正；如必须扩大范围，用 begin_design_plan 提交变更。`
  const id = 'nodeId' in op ? String(op.nodeId) : undefined
  const node = id ? useScene.getState().nodes[id as AnyNodeId] : undefined
  if ((node?.metadata as { locked?: boolean } | undefined)?.locked) return '目标物件已锁定。'
  if (
    id &&
    ['remove_node', 'remove_item'].includes(op.type) &&
    !task.created.includes(id) &&
    !plan.removeIds.includes(id)
  )
    return '未授权删除该物件。'
  if (id && op.type === 'move_item' && !task.created.includes(id) && !plan.moveExisting)
    return '需要保留已有布局。'
  const ctx = serializeSceneContext(
    'levelId' in op && typeof op.levelId === 'string' ? op.levelId : undefined,
  )
  if (op.type === 'plugin_action') {
    for (const command of op.commands) {
      const old = command.op === 'update' ? useScene.getState().nodes[command.id] : undefined
      if ((old?.metadata as { locked?: boolean } | undefined)?.locked) return '插件目标已锁定。'
      if (
        command.op === 'update' &&
        ('position' in command.data || 'rotation' in command.data) &&
        !task.created.includes(command.id) &&
        !plan.moveExisting
      )
        return '未授权插件移动现有物件。'
      const edited = command.op === 'create' ? command.node : command.data
      const locations = [
        old && 'position' in old ? old.position : null,
        'position' in edited ? edited.position : null,
      ]
      if (
        plan.rooms.length &&
        locations.some(
          (p) => Array.isArray(p) && p.length === 3 && !plan.rooms.includes(roomAt(ctx, p)),
        )
      )
        return '插件位置超出已批准的房间。'
    }
  }
  if (plan.rooms.length) {
    for (const position of [
      node && 'position' in node ? node.position : null,
      'position' in op ? op.position : null,
    ]) {
      if (
        Array.isArray(position) &&
        position.length === 3 &&
        !plan.rooms.includes(roomAt(ctx, position))
      )
        return '位置超出已批准的房间。'
    }
  }
  if (
    op.type === 'add_item' &&
    op.asset &&
    plan.goals.length &&
    !plan.migrated &&
    !plan.goals.some(
      (g) => g.roomId === roomAt(ctx, op.position) && purpose(g.purpose) === purpose(op.asset!.id),
    )
  )
    return '该物件未列入此房间的授权目标。'
}
function captureDesignView(): Promise<string | null> {
  if (typeof document === 'undefined' || document.hidden) return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    const settle = (image: string | null) => {
      if (done) {
        if (image) URL.revokeObjectURL(image)
        return
      }
      done = true
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', hidden)
      resolve(image)
    }
    const hidden = () => {
      if (document.hidden) settle(null)
    }
    const timeout = setTimeout(() => settle(null), 1000)
    document.addEventListener('visibilitychange', hidden)
    void captureScreenshot().then(settle, () => settle(null))
  })
}
export function reconcile(task: Task) {
  for (const entry of Object.values(task.receipts))
    if (entry.kind === 'checking' && entry.changes?.length) {
      const nodes = useScene.getState().nodes
      if (entry.changes.every((c) => JSON.stringify(nodes[c.id] ?? null) === c.after)) {
        for (const c of entry.changes)
          if (c.created && !task.created.includes(c.id)) task.created.push(c.id)
        entry.kind = 'committed'
        entry.value = { reconciled: true, ids: entry.changes.map((c) => c.id) }
        delete entry.changes
      }
    }
}
export async function dispatch(
  task: Task,
  project: string,
  save: () => void,
  name: string,
  args: Record<string, unknown>,
  callId: string,
  guard: () => void,
  recordChat = true,
) {
  guard()
  if (['__proto__', 'constructor', 'prototype'].includes(callId))
    return { error: '无效的工具调用标识' }
  if (!validateToolArguments(name, args)) {
    if (name === 'update_item' && ('position' in args || 'rotationY' in args))
      return {
        error:
          'update_item 用于调整尺寸。移动或旋转家具请用 move_item，并传入 nodeId、position 和 rotationY。',
      }
    return { error: name + ' 工具参数无效，请按该工具定义检查字段和必填项。' }
  }
  if (name === 'set_edit_scope') {
    if (task.status === 'running') return { error: '执行中不能扩大权限，请重新讨论方案。' }
    const plan = structuredClone(args) as unknown as DesignPlan
    const catalog = getAIRuntime().catalog
    for (const goal of plan.goals) {
      const label = goal.purpose.replace(/\s*[（(][^()（）]*[)）]\s*$/u, '').trim()
      if (/[/／、+＋]/.test(label) && catalog.resolveSlug(label).matchType !== 'exact') {
        const candidates = label
          .split(/[/／、+＋]/)
          .map((part) => purpose(part.trim()))
          .filter((id) => catalog.resolveSlug(id).matchType === 'exact')
        return {
          error: `目标“${goal.purpose}”（数量 ${goal.quantity}）需要一个目录 ID。备选家具请自行选一款；两种都需要时分别登记数量。位置说明放入 summary。${candidates.length ? ' 可用 ID：' + candidates.join('、') : ' 参照 inspect_scene 的目录。'} 然后重新调用 set_edit_scope。`,
        }
      }
      goal.purpose = label
    }
    const unknown = plan.tools.filter((t) => !fullToolNames.includes(t))
    if (unknown.length)
      return { error: '未知的动作：' + unknown.join(', '), available: fullToolNames }
    if (plan.goals.some((g) => g.quantity < 0 || g.quantity > 1000))
      return { error: '目标总数必须在 0 到 1000 之间。' }
    const rooms = new Set([
      'unassigned',
      ...Object.values(useScene.getState().nodes)
        .filter((n) => n.type === 'zone')
        .map((z) => z.id),
    ])
    const knownRoom = (id: string) =>
      rooms.has(id) || (plan.tools.includes('add_zone') && /^new:.{1,100}$/.test(id))
    if (
      plan.rooms.some((id) => !knownRoom(id)) ||
      plan.goals.some(
        (g) =>
          !knownRoom(g.roomId) ||
          !g.purpose.trim() ||
          (plan.rooms.length && !plan.rooms.includes(g.roomId)),
      )
    )
      return { error: '请用 inspect_room 返回的真实房间 ID，并将数量目标绑定到授权房间。' }
    if (plan.tools.includes('add_item') && !plan.goals.length)
      return { error: '请列出各房间拟放置家具的用途和目标总数。' }
    const targets = new Set(plan.goals.map((g) => JSON.stringify([g.roomId, purpose(g.purpose)])))
    if (targets.size !== plan.goals.length) return { error: '同一房间和用途只能有一个目标总数。' }
    task.plan = plan
    save()
    return { recorded: true }
  }
  const parsed = parseToolCall(name, args)
  if (!parsed) return { error: '未知工具' }
  const call = { ...args, ...parsed } as AIToolCall
  if (call.tool === 'inspect_room') return roomTool(call, project)
  if (task.status !== 'running' || !task.approved || !task.plan)
    return { error: '正在讨论方案，尚无场景写入授权。' }
  const held = Object.hasOwn(task.receipts, callId) ? task.receipts[callId] : undefined
  if (held)
    return held.kind === 'committed' ? held.value : { error: '上次提交结果待核对，已阻止重放' }
  if (Object.values(task.receipts).some((r) => r.kind === 'checking'))
    return { error: '现场存在待核对的提交。暂停写入以避免重复。' }
  if (call.tool === 'set_room_goal') {
    const agreed = task.plan.goals.find(
      (g) => g.roomId === call.roomId && purpose(g.purpose) === purpose(call.purpose),
    )
    if (!agreed && !task.plan.migrated) return { error: '该房间或用途不在已批准的目标中。' }
    if (
      agreed &&
      (call.quantity !== agreed.quantity || (agreed.required && call.status === 'abandoned'))
    )
      return {
        error: '用户授权的目标总数为 ' + agreed.quantity + '，不能提升或放弃。请继续其他未完成项。',
      }
    return roomTool(call, project)
  }
  if (
    (call.tool === 'propose_placement' || call.tool === 'enter_walkthrough') &&
    !task.plan.tools.includes(call.tool)
  )
    return { error: '该动作不在获准方案中。' }
  if (call.tool === 'propose_placement') {
    assistant(call.question, [call])
    return { presented: true }
  }
  if (call.tool === 'enter_walkthrough') {
    useViewer.getState().setWalkthroughMode(true)
    return { entered: true }
  }
  const message = recordChat ? assistant('', [call]) : callId,
    chat = useAIChat.getState()
  if (isRoomPresetToolCall(call)) {
    if (!task.plan.tools.includes(call.tool) || getRoomPresetProvider().available === false)
      return { error: '预设操作未启用或未授权' }
    const [operation] = validateAllToolCalls([call])
    if (!operation) return { error: '预设操作无效' }
    if (
      task.plan.rooms.length &&
      operation.type === 'save_room_preset' &&
      !task.plan.rooms.includes(operation.zoneId)
    )
      return { error: '预设房间超出授权范围。' }
    if (
      task.plan.rooms.length &&
      operation.type === 'insert_room_preset' &&
      !task.plan.rooms.includes(
        roomAt(serializeSceneContext(operation.levelId), [
          operation.position[0],
          0,
          operation.position[1],
        ]),
      )
    )
      return { error: '预设放置位置超出授权范围。' }
    guard()
    task.receipts[callId] = { kind: 'checking' }
    save()
    const result = await executeRoomPresetToolCalls([call], message)
    task.created.push(...(result.details.createdNodeIds ?? []))
    task.receipts[callId] = { kind: 'committed', value: result }
    save()
    return result
  }
  const scope = placementScope()
  const before = recordChat ? await captureDesignView() : null
  guard()
  if (before) chat.setScreenshotBefore(message, before)
  if (
    scope.level !== placementScope().level ||
    (scope.scene.nodes !== placementScope().scene.nodes && !unchangedPlacementScope(scope, [call]))
  )
    return { error: '场景发生人工修改，请先重新检查', refreshRequired: true }
  const calls = [call],
    brief = '继续 ' + task.lastInput
  const pending = skipCommitted(
    project,
    task.taskId,
    calls,
    validateAllToolCalls(calls, { snapWallCoordinates: false }),
  )
  if (!task.plan.goals.length) trackPlacementGoals(pending, project, brief)
  const roomCounts = new Map<string, number>()
  const ops = groupPlacementResults(
    guardContinuation(pending, project, task.plan.goals.length ? '继续' : brief).map((op) => {
      if (op.type === 'add_item' && op.asset && op.status !== 'invalid') {
        const ctx = serializeSceneContext(op.levelId),
          room = roomAt(ctx, op.position),
          kind = purpose(op.asset.id)
        const limit = task.plan!.goals.find((g) => g.roomId === room && purpose(g.purpose) === kind)
        if (limit) {
          const k = JSON.stringify([room, kind])
          const count =
            roomCounts.get(k) ??
            ctx.items.filter(
              (i) =>
                roomAt(ctx, i.position) === room && purpose(i.catalogSlug ?? i.name ?? '') === kind,
            ).length
          if (count >= limit.quantity)
            return { ...op, status: 'invalid' as const, errorReason: '该房间已达到获准的总数量。' }
          roomCounts.set(k, count + 1)
        }
      }
      const why = permission(task.plan!, task, op)
      return why ? { ...op, status: 'invalid' as const, errorReason: why } : op
    }),
    calls,
  )
  const valid = ops.filter((op) => op.status !== 'invalid')
  if (recordChat) chat.setOperations(message, ops)
  if (!valid.length) {
    if (recordChat) chat.rejectOperations(message)
    return buildToolResult(name, ops)
  }
  try {
    guard()
    applyGhostPreview(valid, task.taskId + ':' + callId)
    const preview = useAIPreview.getState().preview
    if (!preview) throw Error('没有生成可提交的场景变更')
    if (task.metrics && task.metrics.firstPreviewMs === undefined)
      task.metrics.firstPreviewMs = Date.now() - task.metrics.startedAt
    task.receipts[callId] = {
      kind: 'checking',
      changes: preview.changes.map((c) => ({
        id: c.id,
        after: JSON.stringify(c.after),
        created: !c.before && !!c.after,
      })),
    }
    save()
    const log = confirmGhostPreview(valid)
    log.messageId = message
    chat.addOperationLog(log)
    if (recordChat) chat.confirmOperations(message)
    invalidateSceneCache()
    const ids = log.createdNodeIds ?? []
    const operationIds = ops.map((op) => log.operationNodeIds?.[valid.indexOf(op)] ?? [])
    const result = {
      ...buildToolResult(name, ops, ids, {
        removedNodeIds: log.removedNodes?.map((r) => r.node.id),
      }),
      requestId: log.requestId,
      operations: ops.map((op, i) => ({
        action: op.type,
        status: op.status === 'invalid' ? 'invalid' : 'committed',
        ids: operationIds[i],
        ...('errorReason' in op && { reason: op.errorReason }),
        ...('adjustmentReason' in op && { adjustment: op.adjustmentReason }),
      })),
    }
    // Track newly planned rooms by the actual ID produced by their authorized command.
    for (const [index, op] of ops.entries()) {
      if (op.type !== 'add_zone' || !op.name || op.status === 'invalid') continue
      const id = operationIds[index]?.find((id) => useScene.getState().nodes[id]?.type === 'zone')
      if (!id) continue
      const alias =
        task.bindFirstZone && task.bindFirstZone === op.levelId ? 'unassigned' : 'new:' + op.name
      if (alias === 'unassigned') delete task.bindFirstZone
      task.plan.rooms = task.plan.rooms.map((room) => (room === alias ? id : room))
      for (const g of task.plan.goals)
        if (g.roomId === alias) {
          g.roomId = id
          roomTool(
            {
              tool: 'set_room_goal',
              roomId: id,
              levelId: op.levelId,
              purpose: g.purpose,
              quantity: g.quantity,
              status: 'planned',
            },
            project,
          )
        }
    }
    task.created.push(...ids)
    task.receipts[callId] = { kind: 'committed', value: result }
    save()
    recordReceipt(project, task.taskId, calls, ops, ids, operationIds)
    if (before)
      void captureDesignView()
        .then((after) => {
          if (after) chat.setScreenshotAfter(message, after)
        })
        .catch(() => {})
    return result
  } catch (e) {
    // These adapter failures occur before applying any node change.
    if (
      e instanceof Error &&
      ['STALE_PREVIEW', 'INVALID_PREVIEW', 'READ_ONLY', 'DISPOSED'].includes(e.message)
    ) {
      delete task.receipts[callId]
      save()
    }
    clearGhostPreview()
    if (recordChat) chat.rejectOperations(message)
    throw e
  }
}
