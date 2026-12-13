import { type AnyNodeId, useScene } from '@pascal-app/core'
import { create } from 'zustand'
import { useAIChat } from './ai-chat-store'
import { clearGhostPreview } from './ai-preview-manager'
import { formatSceneContextForPrompt, serializeSceneContext } from './ai-scene-serializer'
import type { DesignPlan } from './design-plan'
import { assistant, dispatch, reconcile, type Task } from './harness-tools'
import { placementScope, unchangedPlacementScope } from './placement-scope'
import {
  clearRoomProgress,
  importPreviousRequests,
  lastAcceptedDesign,
  progressContext,
  roomReport,
  roomAt,
  purpose,
  roomTool,
} from './room-progress'
import { getAIRuntime, getRoomPresetProvider } from './runtime'
import { getAIConnection } from './runtime/default-transport'
import { formatRoomPresetSummary } from './runtime/default-room-presets'
import { fullToolNames } from './tool-validation'
import type { AIToolCall } from './types'

export type Review = {
  id: string
  detail: string
  question: string
  intent: { approve: string }
  options: { label: string; description?: string }[]
}
export const useDesignReview = create<{ review: Review | null; scope: DesignPlan | null }>(() => ({
  review: null,
  scope: null,
}))
const approveText =
  /^(?:确认(?:执行|方案)?|同意(?:执行)?|开始(?:执行|吧|布置|干活)?|就按(?:这个|该|此)?方案(?:执行|做)?|继续(?:执行|布置|完成)?|好[的啊]?|可以|approve|start|continue|resume)[！!。\s]*$/i
const stopText = /^(?:暂停|停止|先停一下|stop|pause)[。!！\s]*$/i
const statusText = /^(?:进度|现在做到哪了|进度如何|status)[?？。\s]*$/i
function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const s = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}
function scopeKey() {
  const project = liveProject(),
    root = useScene.getState().rootNodeIds[0]
  if (!root) throw Error('场景尚未载入')
  return project === 'local-editor' ? project + ':' + root : project
}
const storage = (key: string) => 'pascal-harness-v1:' + key
function load(key: string): Task {
  const raw = localStorage.getItem(storage(key))
  return raw
    ? JSON.parse(raw)
    : {
        session: uuid(),
        native: false,
        status: 'discuss',
        taskId: uuid(),
        created: [],
        receipts: {},
        lastInput: '',
      }
}
function save(key: string, task: Task) {
  localStorage.setItem(storage(key), JSON.stringify(task))
}
async function request(body: object, signal?: AbortSignal) {
  const r = await fetch('/api/ai/harness', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const value = await r.json()
  if (!r.ok) throw Error(value.error ?? 'Harness 连接失败')
  return value
}
async function rpc(body: { action: string; [key: string]: unknown }, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request(body, signal)
    } catch (error) {
      if (
        signal?.aborted ||
        !(error instanceof TypeError) ||
        attempt >= 2 ||
        !['poll', 'reply'].includes(body.action)
      )
        throw error
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
    }
  }
}
type Active = {
  key: string
  run: string
  abort: AbortController
  task: Task
  step: number
  fence: number
  answer?: (approved: boolean) => void
}
let active: Active | null = null
let previousStop: Promise<unknown> = Promise.resolve()
let writing: Promise<unknown> = Promise.resolve()
export function detachHarness(pause = false) {
  const a = active
  if (a) {
    if (pause) {
      a.task.status = 'paused'
      save(a.key, a.task)
    }
    active = null
    a.abort.abort()
    a.answer?.(false)
    previousStop = rpc({ action: 'stop', run: a.run }).catch(() => {})
    clearGhostPreview()
  }
  useDesignReview.setState({ review: null, scope: null })
  useAIChat.setState({
    isAIProcessing: false,
    isStreaming: false,
    streamingContent: '',
    loopState: 'idle',
  })
}
export function clearHarness() {
  detachHarness(true)
  const key = storage(scopeKey())
  localStorage.removeItem(key)
  sessionStorage.removeItem(key + ':owner')
  clearRoomProgress(liveProject())
}
export function answerDesignReview(approved: boolean) {
  active?.answer?.(approved)
}
function liveProject() {
  return useAIChat.getState().currentProjectId ?? 'local-editor'
}
function legacyPlan(project: string): DesignPlan | undefined {
  const summary = lastAcceptedDesign(project)
  if (!summary) return
  const ctx = serializeSceneContext(),
    report = roomReport(ctx, project)
  // Old chats had no structured quantities. Existing single-instance furnishings satisfy
  // an unquantified request in that room; only a new user-approved plan can increase it.
  const goals =
    report.rooms?.flatMap((room) =>
      Object.entries(room.counts)
        .filter(([kind]) =>
          ['sofa', 'fridge', 'television', 'tv-stand', 'coffee-table', 'dining-table'].includes(
            kind,
          ),
        )
        .map(([kind, count]) => ({
          roomId: room.room,
          purpose: kind,
          quantity: count,
          required: true,
        })),
    ) ?? []
  return {
    summary,
    migrated: true,
    rooms: [],
    tools: ['add_item', ...(/搬回|落位修正|移动家具|归位/.test(summary) ? ['move_item'] : [])],
    moveExisting: /搬回|落位修正|移动家具|归位/.test(summary),
    removeIds: [],
    goals,
  }
}
function outstandingGoals(plan: DesignPlan) {
  return plan.goals.flatMap((goal) => {
    if (!goal.required) return []
    const node = useScene.getState().nodes[goal.roomId as AnyNodeId]
    const ctx = serializeSceneContext(node?.parentId ?? undefined)
    const count = ctx.items.filter(
      (item) =>
        roomAt(ctx, item.position) === goal.roomId &&
        purpose(item.catalogSlug) === purpose(goal.purpose),
    ).length
    return count < goal.quantity
      ? [(node?.name ?? goal.roomId) + ' · ' + goal.purpose + '：' + count + ' / ' + goal.quantity]
      : []
  })
}
async function execute(key: string, input: string, recover: boolean) {
  await previousStop
  if (active) return
  const task = load(key),
    project = liveProject(),
    chat = useAIChat.getState()
  importPreviousRequests(project, chat.messages)
  const continuation = approveText.test(input)
  if (!task.plan && !task.presented && continuation && task.previous)
    Object.assign(task, task.previous)
  if (!task.native && !task.plan && continuation) {
    task.plan = legacyPlan(project)
    if (task.plan) task.approved = task.plan.summary
  }
  const explicitApproval =
    !recover && continuation && !/^(?:继续|continue|resume)[！!。\s]*$/i.test(input)
  let execute =
    !!task.plan &&
    !!(task.approved || (explicitApproval && task.presented)) &&
    (recover || continuation)
  if (execute) {
    task.approved = task.approved ?? task.presented ?? task.plan!.summary
    task.status = 'running'
  } else {
    if (task.approved && task.plan)
      task.previous = {
        approved: task.approved,
        plan: task.plan,
        taskId: task.taskId,
        created: task.created,
        receipts: task.receipts,
        lastInput: task.lastInput,
      }
    if (/重新规划|修改方案|换个任务|新任务|replan|new task/i.test(input)) delete task.previous
    task.status = 'discuss'
    delete task.approved
    delete task.plan
    delete task.presented
  }
  if (!continuation && !recover) task.lastInput = input
  reconcile(task)
  let acquired = false
  const a: Active = { key, run: uuid(), abort: new AbortController(), task, step: 0, fence: -1 }
  active = a
  task.metrics = { startedAt: Date.now(), steps: 0, tokens: 0 }
  const signal = a.abort.signal
  const guard = () => {
    signal.throwIfAborted()
    if (active !== a || scopeKey() !== key) throw Error('场景已切换')
  }
  let baseline = placementScope()
  let inspectRequired = false
  const ctx = serializeSceneContext()
  const history =
    task.native || task.plan?.migrated
      ? ''
      : chat
          .getConversationHistory()
          .slice(-35)
          .map((m) => m.role + ' ' + m.content)
          .join('\n')
  const prompt = [
    execute
      ? '执行已获授权，先检查实时房间清单，然后继续未完成项。'
      : '讨论设计；需要执行时，先 set_edit_scope 然后 exit_plan_mode 供用户批准。',
    input,
    formatSceneContextForPrompt(ctx),
    progressContext(ctx, project),
    '当前获准方案（数量是房间总数）。旧计划中“补沙发”等条目表示补足目标。现场已满足就勾选完成。禁止自行上调数量。',
    JSON.stringify(task.plan ?? {}),
    '已完成，保留这些节点，绝不能请求增加同用途家具或提高对应目标：' +
      JSON.stringify(
        (task.plan?.goals ?? []).flatMap((g) => {
          const ids = ctx.items
            .filter(
              (i) =>
                roomAt(ctx, i.position) === g.roomId &&
                purpose(i.catalogSlug) === purpose(g.purpose),
            )
            .map((i) => i.id)
          return ids.length >= g.quantity
            ? [{ room: g.roomId, purpose: g.purpose, total: g.quantity, ids }]
            : []
        }),
      ),
    'Available editor actions: ' + fullToolNames.join(', '),
    'Asset catalog: ' + getAIRuntime().catalog.generateSummary(),
    formatRoomPresetSummary(getRoomPresetProvider().list()),
    history,
  ].join('\n')
  try {
    chat.clearError()
    useAIChat.setState({
      isAIProcessing: true,
      isStreaming: true,
      iterationCount: 0,
      loopState: 'running',
    })
    const previousRun = sessionStorage.getItem(storage(key) + ':owner')
    if (recover && previousRun && navigator.locks)
      await rpc({ action: 'stop', run: previousRun }, signal).catch(() => {})
    await rpc(
      {
        action: 'start',
        scene: key,
        run: a.run,
        session: task.session,
        resume: task.native,
        execute,
        actions: task.plan?.tools ?? [],
        presets: getRoomPresetProvider().available !== false,
        ...getAIConnection(),
        prompt,
      },
      signal,
    )
    acquired = true
    sessionStorage.setItem(storage(key) + ':owner', a.run)
    guard()
    if (execute)
      for (const goal of task.plan!.goals)
        roomTool(
          {
            tool: 'set_room_goal',
            roomId: goal.roomId,
            purpose: goal.purpose,
            quantity: goal.quantity,
            status: 'planned',
          },
          project,
        )
    task.root = useScene.getState().rootNodeIds[0]
    save(key, task)
    while (!signal.aborted) {
      const event = await rpc({ action: 'poll', run: a.run }, signal)
      guard()
      if (event.sessionReady && !task.native) {
        task.native = true
        save(key, task)
      }
      a.step = event.steps ?? a.step
      task.metrics.steps = a.step
      task.metrics.tokens = event.tokens ?? 0
      chat.setIterationCount(a.step)
      useAIChat.setState({ totalTokensUsed: event.tokens ?? 0 })
      if (event.kind === 'waiting') continue
      if (event.kind === 'failed' || event.reason === 'error')
        throw Error(event.text || 'Harness 运行失败')
      if (event.kind === 'done') {
        const missing = execute && task.plan ? outstandingGoals(task.plan) : []
        if (missing.length) {
          assistant([event.text, '现场复核仍有未完成项', ...missing].filter(Boolean).join('\n'))
        } else if (event.text) assistant(event.text)
        task.status = execute ? (missing.length ? 'paused' : 'done') : 'discuss'
        save(key, task)
        break
      }
      let value: unknown
      if (event.kind === 'review') {
        const q = event.payload.questions[0] as Review
        if (!task.plan || !q?.intent?.approve) {
          value = { cancelled: true }
        } else {
          task.presented = q.detail
          save(key, task)
          assistant(q.detail)
          useDesignReview.setState({ review: q, scope: task.plan })
          const heartbeat = setInterval(() => {
            void rpc({ action: 'ping', run: a.run }, signal).catch(() => {
              if (active === a) detachHarness(true)
            })
          }, 30000)
          const ok = await new Promise<boolean>((resolve) => {
            a.answer = resolve
          }).finally(() => clearInterval(heartbeat))
          a.answer = undefined
          useDesignReview.setState({ review: null, scope: null })
          guard()
          if (ok) {
            execute = true
            task.status = 'running'
            task.approved = q.detail
            task.taskId = uuid()
            task.created = []
            task.receipts = {}
            for (const goal of task.plan.goals)
              roomTool(
                {
                  tool: 'set_room_goal',
                  roomId: goal.roomId,
                  purpose: goal.purpose,
                  quantity: goal.quantity,
                  status: 'planned',
                },
                project,
              )
            save(key, task)
          } else {
            delete task.presented
            delete task.plan
            save(key, task)
          }
          value = ok
            ? { answers: [{ id: q.id, selected: [q.intent.approve] }] }
            : { cancelled: true }
        }
      } else if (event.kind === 'tool') {
        const { name, args, callId } = event.payload
        const now = placementScope()
        if (a.step <= a.fence) {
          value = { error: '收到新的用户要求，此操作已作废。请按新要求重新检查房间。' }
        } else if (
          name !== 'inspect_room' &&
          (inspectRequired ||
            baseline.level !== now.level ||
            (baseline.scene.nodes !== now.scene.nodes &&
              !unchangedPlacementScope(baseline, [{ ...args, tool: name } as AIToolCall])))
        ) {
          inspectRequired = true
          value = { error: '场景发生了人工修改，请重新 inspect_room 核对现场。' }
        } else {
          try {
            const step = a.step
            value = await dispatch(
              task,
              project,
              () => save(key, task),
              name,
              args,
              callId,
              () => {
                guard()
                if (step <= a.fence) throw Error('用户已修改要求，此操作已取消。')
              },
            )
            if (
              name === 'inspect_room' &&
              value &&
              typeof value === 'object' &&
              !('error' in value)
            )
              inspectRequired = false
            if (value && typeof value === 'object' && 'refreshRequired' in value)
              inspectRequired = true
          } catch (e) {
            guard()
            value = { error: e instanceof Error ? e.message : String(e) }
          }
        }
        baseline = placementScope()
      } else throw Error('未知 Harness 事件')
      await rpc({ action: 'reply', run: a.run, id: event.id, value }, signal)
    }
  } catch (e) {
    if (!signal.aborted) {
      if (acquired) {
        if (!(e instanceof TypeError)) task.status = 'paused'
        save(key, task)
      }
      chat.setStreamError(e instanceof Error ? e.message : String(e))
    }
  } finally {
    if (active === a) {
      active = null
      useDesignReview.setState({ review: null, scope: null })
      useAIChat.setState({
        isAIProcessing: false,
        isStreaming: false,
        loopState: 'idle',
        streamingContent: '',
      })
      void rpc({ action: 'stop', run: a.run }).catch(() => {})
    }
  }
}
export async function sendDesignMessage(input: string, recover = false) {
  try {
    if (stopText.test(input)) {
      detachHarness(true)
      return
    }
    if (statusText.test(input)) {
      const report = roomReport(serializeSceneContext(), liveProject())
      assistant(
        report.goals.map((g) => g.purpose + ' · 剩余 ' + g.remaining).join('\n') ||
          (active ? '正在核对房间。' : '当前房间没有已记录的家具目标。'),
      )
      return
    }
    if (
      active?.answer &&
      approveText.test(input) &&
      !/^(?:继续|continue|resume)[！!。\s]*$/i.test(input)
    ) {
      answerDesignReview(true)
      return
    }
    if (
      active &&
      !active.answer &&
      active.task.status === 'running' &&
      !/重新规划|修改方案|换个任务|新任务|replan|new task/i.test(input)
    ) {
      const a = active
      a.fence = a.step
      a.task.lastInput += '\n' + input
      save(a.key, a.task)
      const received = await rpc({ action: 'steer', run: a.run, value: input }, a.abort.signal)
      a.fence = Math.max(a.fence, received.step ?? 0)
      return
    }
    if (active) {
      detachHarness()
      await writing
      await previousStop
    }
    const key = scopeKey()
    if (recover && load(key).root && load(key).root !== useScene.getState().rootNodeIds[0]) return
    if (recover && load(key).status !== 'running') return
    if (navigator.locks) {
      writing = navigator.locks.request(storage(key), { ifAvailable: true }, async (lock) => {
        if (!lock) {
          if (!recover) useAIChat.getState().setStreamError('此场景已有编辑器在执行任务')
          return
        }
        await execute(key, input, recover)
      })
      await writing
    } else {
      writing = execute(key, input, recover)
      await writing
    }
  } catch (e) {
    useAIChat.getState().setStreamError(e instanceof Error ? e.message : String(e))
  }
}
export function recoverDesignTask() {
  if (!active && getAIConnection().profileId && useScene.getState().rootNodeIds.length)
    void sendDesignMessage('继续', true)
}
export function watchDesignRecovery() {
  recoverDesignTask()
  window.addEventListener('online', recoverDesignTask)
  let root = useScene.getState().rootNodeIds[0]
  const unsub = useScene.subscribe((state) => {
    if (state.rootNodeIds[0] !== root) {
      root = state.rootNodeIds[0]
      recoverDesignTask()
    }
  })
  return () => {
    unsub()
    window.removeEventListener('online', recoverDesignTask)
  }
}
export function disconnectDesignPage() {
  if (active)
    navigator.sendBeacon(
      '/api/ai/harness',
      new Blob([JSON.stringify({ action: 'stop', run: active.run })], { type: 'application/json' }),
    )
  detachHarness()
}
