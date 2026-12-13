import { pointInPolygon, useScene } from '@pascal-app/core'
import { catalogZhCN } from '../../i18n/catalog-messages'
import { serializeSceneContext } from './ai-scene-serializer'
import type { AIToolCall, ChatMessage, SceneContext, ValidatedOperation } from './types'
import type { RoomTaskTool } from './types/tool-call-types'

type Goal = {
  level: string
  room: string
  purpose: string
  quantity: number
  status: 'planned' | 'abandoned'
  source?: 'requested'
}
type Journal = {
  decisions?: { id: string; question: string; answer: string }[]
  requests?: { id: string; text: string }[]
  receipts?: { turn: string; action: string; ids: string[] }[]
  goals: Goal[]
  events: { id: string; text: string }[]
}
const empty = (): Journal => ({ goals: [], events: [] })
const temporary = new Map<string, Journal>()
function readJournal(project: string) {
  const root = useScene.getState().rootNodeIds[0]
  const draft = root && 'pascal-ai-progress:draft:' + root
  const key = project === 'local-editor' ? draft : 'pascal-ai-progress:' + project
  let data = empty()
  try {
    if (key) {
      const cached = temporary.get(key)
      if (cached) data = cached
      else {
        const raw = localStorage.getItem(key) ?? (draft && localStorage.getItem(draft))
        if (raw) data = JSON.parse(raw)
      }
      if (!Array.isArray(data.goals) || !Array.isArray(data.events)) data = empty()
    }
  } catch {}
  // Earlier journals stored both translated goals and resource identifiers.
  // Keep the latest entry for each actual goal, including abandonment.
  const goals = new Map<string, Goal>()
  for (const goal of data.goals) {
    const kind = purpose(goal.purpose)
    goals.set(JSON.stringify([goal.level, goal.room, kind]), { ...goal, purpose: kind })
  }
  return { data: { ...data, goals: [...goals.values()] }, key }
}
export function clearRoomProgress(project: string) {
  const root = useScene.getState().rootNodeIds[0]
  const keys = [readJournal(project).key, root && 'pascal-ai-progress:draft:' + root]
  for (const key of keys) {
    if (key) {
      temporary.delete(key)
      localStorage.removeItem(key)
    }
  }
}
function save(key: string | undefined, data: Journal) {
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify(data))
    temporary.delete(key)
  } catch {
    if (!temporary.has(key))
      console.warn(
        'Agent task memory is only available in this session because local storage is unavailable.',
      )
    temporary.set(key, data)
  }
}
export function remember(project: string | null, id: string, text: string) {
  if (!project) return
  const { data, key } = readJournal(project)
  if (text.startsWith('User: ')) {
    const requests = (
      data.requests ?? data.events.filter((e) => e.text.startsWith('User: '))
    ).filter((e) => e.id !== id)
    requests.push({ id, text: text.slice(0, 1200) })
    data.requests = requests.length > 25 ? [requests[0]!, ...requests.slice(-24)] : requests
  }
  data.events = [
    ...data.events.filter((e) => e.id !== id),
    { id, text: text.slice(0, 1200) },
  ].slice(-100)
  save(key, data)
}
export function importPreviousRequests(project: string, messages: ChatMessage[]) {
  const { data, key } = readJournal(project)
  if (!key) return
  let changed = false
  if (!data.events.length) {
    const users = messages.filter((m) => m.role === 'user')
    data.events = (users.length > 25 ? [users[0]!, ...users.slice(-24)] : users).map((m) => ({
      id: m.id,
      text: 'User: ' + m.content.slice(0, 1200),
    }))
    changed = data.events.length > 0
  }
  // Legacy sessions stored the full proposed plan in ask_user, often with empty assistant text.
  // Pair only consecutive question/answer messages so later requests cannot approve an old choice.
  for (let i = 1; i < messages.length; i++) {
    const answer = messages[i]!,
      previous = messages[i - 1]!
    if (
      answer.role !== 'user' ||
      previous.role !== 'assistant' ||
      data.decisions?.some((d) => d.id === answer.id)
    )
      continue
    const question = previous.toolCalls
      ?.slice()
      .reverse()
      .find((c) => c.tool === 'ask_user')
    const proposal =
      question?.tool === 'ask_user'
        ? question.question
        : !previous.toolCalls?.length && /计划|步骤|清单|\bplan\b/i.test(previous.content)
          ? previous.content
          : ''
    if (!proposal) continue
    data.decisions = [
      ...(data.decisions ?? []),
      { id: answer.id, question: proposal.slice(0, 3500), answer: answer.content.slice(0, 1000) },
    ].slice(-8)
    changed = true
  }
  if (changed) save(key, data)
}
export function lastAcceptedDesign(project: string) {
  const decision = readJournal(project)
    .data.decisions?.filter(({ answer }) => {
      const text = answer.trim()
      if (/暂不|先不|不要执行|只讨论|先讨论|别执行|don't|do not|not yet/i.test(text)) return false
      return /^(?:好[的啊]?(?:[，,。！\s]|$)|同意|确认|可以(?:执行|开始|[。！\s]*$)|开始|按.*(?:计划|方案)|继续(?:执行|布置|完成)?[。！\s]*$|ok\b|yes\b|approve\b)/i.test(
        text,
      )
    })
    .at(-1)
  return decision && decision.question + '\n用户答复：' + decision.answer
}
function actionKeys(calls: AIToolCall[]) {
  const keys: string[] = []
  for (const call of calls) {
    const entries = call.tool === 'batch_operations' ? call.operations : [call]
    for (const entry of entries) {
      const record = entry as unknown as Record<string, unknown>
      const type = record.tool ?? record.type
      const fields = Object.entries(record)
        .filter(([k]) => !['tool', 'type', 'description', 'reason', 'groupId'].includes(k))
        .sort(([a], [b]) => a.localeCompare(b))
      keys.push(JSON.stringify([type, fields]))
    }
  }
  return keys
}
const alreadyExecuted = '已执行过此操作，请继续其他待办。'
const wrongRoom = '该用途的目标在其他房间。请在约定房间内摆放，空间不足时保留待办。'
export function skipCommitted(
  project: string,
  turn: string,
  calls: AIToolCall[],
  ops: ValidatedOperation[],
) {
  const { data } = readJournal(project),
    keys = actionKeys(calls)
  if (keys.length !== ops.length) return ops
  return ops.map((op, i) =>
    data.receipts?.some(
      (r) =>
        r.turn === turn &&
        r.action === keys[i] &&
        (op.type !== 'add_item' ||
          !r.ids.length ||
          r.ids.some(
            (id) =>
              !!useScene.getState().nodes[
                id as keyof ReturnType<typeof useScene.getState>['nodes']
              ],
          )),
    )
      ? { ...op, status: 'invalid' as const, errorReason: alreadyExecuted }
      : op,
  )
}
export function recordReceipt(
  project: string,
  turn: string,
  calls: AIToolCall[],
  ops: ValidatedOperation[],
  ids: string[],
  operationIds?: string[][],
) {
  const { data, key } = readJournal(project),
    keys = actionKeys(calls)
  if (ops.length !== keys.length) return
  data.receipts = [
    ...(data.receipts ?? []),
    ...ops.flatMap((op, i) =>
      op.status === 'invalid' ? [] : [{ turn, action: keys[i]!, ids: operationIds?.[i] ?? ids }],
    ),
  ].slice(-300)
  save(key, data)
}
const aliases: [RegExp, string][] = [
  [/^fireplace(?:-movn1fnn)?$/, 'fireplace'],
  [/^(?:书桌椅|电脑椅|desk-chair)$/, 'office-chair'],
  [/^(?:书桌|写字台|desk|writing-desk)$/, 'office-table'],
  [/^(?:绿植|室内绿植|盆栽|houseplant)$/, 'indoor-plant'],
  [/^(?:挂画|墙面挂画|wall-art)$/, 'picture'],
  [/^(?:休闲椅|单人休闲椅)$/, 'lounge-chair'],
  [/沙发桌|sofa-table|茶几|coffee-table/, 'coffee-table'],
  [/沙发|sofa|couch|loveseat/, 'sofa'],
  [/床头柜|bedside-table|nightstand/, 'nightstand'],
  [
    /户外座椅|院落座椅|庭院座椅|躺椅|日光浴床|outdoor-(?:seating|chair|bench)|patio-chair|sunbed|sun-lounger/,
    'outdoor-seating',
  ],
  [/台灯|桌灯|table-lamp|desk-lamp/, 'table-lamp'],
  [/橱柜|厨房柜体|kitchen-cabinet/, 'kitchen-cabinet'],
  [/餐椅|dining-chair/, 'dining-chair'],
  [/餐桌|dining-table/, 'dining-table'],
  [/落地灯|floor-lamp/, 'floor-lamp'],
  [/电视柜|tv-stand/, 'tv-stand'],
  [/电视机|^电视$|television/, 'television'],
  [/地毯|carpet|\brug\b/, 'rug'],
  [/冰箱|fridge|refrigerator/, 'fridge'],
]
function requestedExtra(message: string, kind: string) {
  const matcher = aliases.find(([, name]) => name === kind)?.[0]
  const parts = message.toLowerCase().split(/[，。；,;.!！]/)
  return parts.some(
    (part) =>
      /再[放加添增]|再来|第二|another|one more|second/i.test(part) &&
      (matcher?.test(part.replace(/\s+/g, '-')) || part.includes(kind)),
  )
}
const catalogIdByLabel = new Map(Object.entries(catalogZhCN).map(([id, label]) => [label, id]))
export function purpose(slug: string) {
  const key = slug.trim().toLowerCase().replace(/\s+/g, '-')
  const id = catalogIdByLabel.get(key) ?? key
  return aliases.find(([pattern]) => pattern.test(id))?.[1] ?? id
}
const area = (polygon: [number, number][]) =>
  Math.abs(
    polygon.reduce((sum, [x, z], i) => {
      const next = polygon[(i + 1) % polygon.length]!
      return sum + x * next[1] - z * next[0]
    }, 0),
  )
export function roomAt(ctx: SceneContext, position: number[]) {
  const [x, , z] = position
  return (
    ctx.zones
      .filter((room) => pointInPolygon(x!, z!, room.polygon))
      .sort((a, b) => area(a.polygon) - area(b.polygon) || a.id.localeCompare(b.id))[0]?.id ??
    'unassigned'
  )
}
function inventory(ctx: SceneContext) {
  return ctx.items.map((item) => ({
    id: item.id,
    room: roomAt(ctx, item.position),
    purpose: purpose(item.catalogSlug),
    name: item.name,
    slug: item.catalogSlug,
    position: item.position,
    dimensions: item.dimensions,
  }))
}
export function roomReport(ctx: SceneContext, project: string, room?: string, offset = 0) {
  const { data } = readJournal(project)
  const items = inventory(ctx)
  const rooms = [...ctx.zones, { id: 'unassigned', name: '未划分区域' }].map((zone) => {
    const counts: Record<string, number> = Object.create(null)
    for (const item of items)
      if (item.room === zone.id) counts[item.purpose] = (counts[item.purpose] ?? 0) + 1
    return { room: zone.id, name: zone.name, counts }
  })
  const goals = data.goals
    .filter((g) => g.level === ctx.levelId && rooms.some((r) => r.room === g.room))
    .map((g) => {
      const ids = items.filter((i) => i.room === g.room && i.purpose === g.purpose).map((i) => i.id)
      return {
        ...g,
        ids,
        remaining: g.status === 'abandoned' ? 0 : Math.max(0, g.quantity - ids.length),
      }
    })
  if (room) {
    const members = items.filter((i) => i.room === room)
    return {
      level: ctx.levelId,
      room: rooms.find((r) => r.room === room),
      items: members.slice(offset, offset + 25),
      total: members.length,
      goals: goals.filter((g) => g.room === room),
    }
  }
  return { level: ctx.levelId, rooms, goals }
}
export function progressContext(ctx: SceneContext, project: string) {
  const { data } = readJournal(project)
  return (
    '\nLive room inventory and task progress:\n' +
    JSON.stringify(roomReport(ctx, project)) +
    '\nOriginal brief and subsequent requests (later changes take precedence):\n' +
    (data.requests ?? data.events.filter((e) => e.text.startsWith('User: ')))
      .map((e) => e.text)
      .join('\n') +
    '\nPrevious proposals and the actual user replies. On resume continue the last agreed task, reconcile each listed missing item, and respect any refusal or correction:\n' +
    JSON.stringify(data.decisions ?? []) +
    '\nRecent operation outcomes:\n' +
    data.events
      .filter((e) => !e.text.startsWith('User: '))
      .slice(-18)
      .map((e) => e.text)
      .join('\n')
  )
}
export function roomTool(call: RoomTaskTool, project: string) {
  const ctx = serializeSceneContext(call.levelId)
  if (!ctx.levelId || (call.levelId && !ctx.levels.some((l) => l.id === call.levelId)))
    return { error: 'Unknown level' }
  if (call.roomId && call.roomId !== 'unassigned' && !ctx.zones.some((z) => z.id === call.roomId))
    return { error: 'Unknown room', rooms: ctx.zones.map((z) => [z.id, z.name]) }
  if (call.tool === 'set_room_goal') {
    if (
      !call.purpose.trim() ||
      call.purpose.length > 100 ||
      call.quantity < 0 ||
      call.quantity > 1000
    )
      return { error: 'Invalid goal' }
    const { data, key } = readJournal(project),
      kind = purpose(call.purpose)
    data.goals = data.goals.filter(
      (g) => !(g.level === ctx.levelId && g.room === call.roomId && g.purpose === kind),
    )
    data.goals.push({
      level: ctx.levelId,
      room: call.roomId,
      purpose: kind,
      quantity: call.quantity,
      status: call.status,
      source: 'requested',
    })
    save(key, data)
  }
  return roomReport(
    ctx,
    project,
    call.roomId,
    call.tool === 'inspect_room' ? Math.max(0, call.offset ?? 0) : 0,
  )
}
const isContinuation = (message: string) =>
  /继续|接着|续做|补齐|补缺|\b(?:continue|resume)\b/i.test(message)
function hasAssignedRoom(data: Journal, level: string, kind: string) {
  return data.goals.some(
    (g) =>
      g.level === level && g.purpose === kind && g.source === 'requested' && g.status === 'planned',
  )
}
export function trackPlacementGoals(ops: ValidatedOperation[], project: string, message: string) {
  const { data, key } = readJournal(project)
  const groups = new Map<string, Goal>()
  const continuing = isContinuation(message)
  for (const op of ops) {
    if (
      op.type !== 'add_item' ||
      !op.asset ||
      (op.status === 'invalid' &&
        (op.errorReason === wrongRoom || op.errorReason === alreadyExecuted))
    )
      continue
    const ctx = serializeSceneContext(op.levelId),
      room = roomAt(ctx, op.position),
      kind = purpose(op.asset.id)
    const id = JSON.stringify([ctx.levelId, room, kind])
    if (!groups.has(id))
      groups.set(id, { level: ctx.levelId, room, purpose: kind, quantity: 0, status: 'planned' })
    groups.get(id)!.quantity++
  }
  for (const g of groups.values()) {
    const previous = data.goals.find(
      (t) => t.level === g.level && t.room === g.room && t.purpose === g.purpose,
    )
    const count = inventory(serializeSceneContext(g.level)).filter(
      (i) => i.room === g.room && i.purpose === g.purpose,
    ).length
    const adding = !continuing || requestedExtra(message, g.purpose)
    if (!previous && !adding && hasAssignedRoom(data, g.level, g.purpose)) continue
    const total = adding ? count + g.quantity : Math.max(count, g.quantity)
    if (!previous) data.goals.push({ ...g, quantity: total })
    else if (adding) {
      previous.quantity = Math.max(total, previous.quantity)
      previous.status = 'planned'
    }
  }
  if (groups.size) save(key, data)
}
export function guardContinuation(ops: ValidatedOperation[], project: string, message: string) {
  const continuing = isContinuation(message)
  const { data } = readJournal(project)
  const planned = new Map<string, number>()
  return ops.map((op) => {
    if (op.type !== 'add_item' || !op.asset || op.status === 'invalid') return op
    const ctx = serializeSceneContext(op.levelId),
      room = roomAt(ctx, op.position),
      kind = purpose(op.asset.id)
    const goal = data.goals.find(
      (g) => g.level === ctx.levelId && g.room === room && g.purpose === kind,
    )
    if (!continuing || requestedExtra(message, kind)) return op
    if (!goal && hasAssignedRoom(data, ctx.levelId, kind))
      return { ...op, status: 'invalid' as const, errorReason: wrongRoom }
    const limit = goal
      ? goal.status === 'abandoned'
        ? 0
        : goal.quantity
      : kind === 'sofa'
        ? 1
        : undefined
    if (limit === undefined) return op
    const key = JSON.stringify([ctx.levelId, room, kind])
    const count =
      planned.get(key) ?? inventory(ctx).filter((i) => i.room === room && i.purpose === kind).length
    if (count >= limit)
      return {
        ...op,
        status: 'invalid' as const,
        errorReason: '已跳过：该房间已满足目标数量或用户已放弃该项。保留现有物件，继续下一缺项。',
      }
    planned.set(key, count + 1)
    return op
  })
}
