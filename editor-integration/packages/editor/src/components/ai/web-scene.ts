import { useAIChat } from './ai-chat-store'
import { formatSceneContextForPrompt, serializeSceneContext } from './ai-scene-serializer'
import type { DesignPlan } from './design-plan'
import { dispatch, reconcile, type Task } from './harness-tools'
import { importPreviousRequests, progressContext, roomTool } from './room-progress'
import { getAIRuntime, getRoomPresetProvider } from './runtime'
import { fullToolNames } from './tool-validation'
import { formatRoomPresetSummary } from './runtime/default-room-presets'

export type WebSceneCall = {
  name: string
  args: Record<string, unknown>
  session: string
  callId: string
  plan?: { id: string; scopeId: string; text: string; scope: Record<string, unknown> }
}
export function hasScenePresets() {
  return getRoomPresetProvider().available !== false
}
export async function executeWebSceneTool(
  project: string,
  scene: string,
  call: WebSceneCall,
  guard: () => void,
) {
  guard()
  const key = 'pascal-web-task:' + JSON.stringify([scene, call.session])
  const state: { task: Task; draft?: DesignPlan; draftId?: string } = JSON.parse(
    localStorage.getItem(key) ?? 'null',
  ) ?? {
    task: {
      session: call.session,
      native: true,
      status: 'discuss',
      taskId: '',
      created: [],
      receipts: {},
      lastInput: '',
    },
  }
  const task = state.task
  const lastPlanKey = 'pascal-web-approved:' + scene
  const save = () => {
    localStorage.setItem(key, JSON.stringify(state))
    if (task.plan && call.plan?.id === task.taskId)
      localStorage.setItem(lastPlanKey, JSON.stringify(task.plan))
  }
  if (call.name === 'inspect_scene') {
    const ctx = serializeSceneContext()
    const latest: DesignPlan | null = JSON.parse(localStorage.getItem(lastPlanKey) ?? 'null')
    const chat = useAIChat.getState()
    importPreviousRequests(project, chat.messages)
    const old: Task | null = JSON.parse(
      localStorage.getItem('pascal-harness-v1:' + scene) ?? 'null',
    )
    return {
      scene: formatSceneContextForPrompt(ctx),
      editActions: fullToolNames.filter(
        (name) =>
          ![
            'batch_operations',
            'propose_placement',
            'ask_user',
            'confirm_preview',
            'reject_preview',
            'inspect_room',
            'set_room_goal',
          ].includes(name) &&
          (hasScenePresets() || !['save_room_preset', 'insert_room_preset'].includes(name)),
      ),
      catalog: getAIRuntime().catalog.generateSummary(),
      presets: formatRoomPresetSummary(getRoomPresetProvider().list()),
      progress: progressContext(ctx, project),
      approvedPlan: call.plan && (task.taskId === call.plan.id ? task.plan : call.plan.scope),
      previousPlan:
        !call.plan &&
        [latest, old?.approved ? old.plan : undefined].find(
          (plan) =>
            plan &&
            [...plan.rooms, ...plan.goals.map((g) => g.roomId)].every(
              (id) => id === 'unassigned' || ctx.zones.some((z) => z.id === id),
            ),
        ),

      proposedPlan: !call.plan ? state.draft : undefined,
    }
  }
  if (call.name === 'set_edit_scope') {
    const candidate: Task = { ...task, status: 'discuss', plan: undefined }
    return dispatch(
      candidate,
      project,
      () => {
        state.draft = candidate.plan
        state.draftId = call.callId
        save()
      },
      call.name,
      call.args,
      call.callId,
      guard,
      false,
    )
  }
  if (call.name !== 'inspect_room') {
    if (!call.plan) return { error: '请先确认本次设计方案。' }
    if (call.plan.id !== task.taskId) {
      const candidate: Task = { ...task, status: 'discuss', plan: undefined }
      const scope =
        call.plan.scope ??
        (call.plan.scopeId && call.plan.scopeId === state.draftId ? state.draft : undefined)
      if (!scope) return { error: '当前 Harness 连接的范围格式已过期，请重新连接本会话。' }
      const result = await dispatch(
        candidate,
        project,
        () => {},
        'set_edit_scope',
        scope,
        call.plan.scopeId,
        guard,
        false,
      )
      if (!candidate.plan) return { error: '已批准的范围未通过当前场景校验。', detail: result }
      const ctx = serializeSceneContext()
      const bindFirstZone =
        !ctx.zones.length &&
        candidate.plan.tools.includes('add_zone') &&
        candidate.plan.rooms.length === 1 &&
        candidate.plan.rooms[0] === 'unassigned'
          ? ctx.levelId
          : undefined
      Object.assign(task, {
        plan: candidate.plan,
        bindFirstZone,
        approved: call.plan.text,
        lastInput: call.plan.text,
        taskId: call.plan.id,
        status: 'running',
        created: [],
        receipts: {},
      })
      delete state.draft
      delete state.draftId
      save()
    }
    if (!task.receipts['$goals']) {
      for (const g of task.plan?.goals ?? []) {
        if (!g.roomId.startsWith('new:') && !(task.bindFirstZone && g.roomId === 'unassigned'))
          roomTool(
            {
              tool: 'set_room_goal',
              roomId: g.roomId,
              purpose: g.purpose,
              quantity: g.quantity,
              status: 'planned',
            },
            project,
          )
      }
      task.receipts['$goals'] = { kind: 'committed' }
      save()
    }
    reconcile(task)
  }
  return dispatch(task, project, save, call.name, call.args, call.callId, guard, false)
}
