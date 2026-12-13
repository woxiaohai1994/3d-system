import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export const name = 'pascal-live-scene'
export const inject = ['tools', 'planMode']

// IPC stays inside the host process tree. Only this plugin can attest to the
// native plan mode and correlate a successful review with its actual tool call.
const pending = new Map()
process.on('message', (message) => {
  if (message?.kind === 'scene-reply') pending.get(message.id)?.(message.value)
})
process.once('disconnect', () => process.exit(0))

function argumentsOf(call) {
  try {return typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments}
  catch {return undefined}
}

// Some older native reviews carried the complete scope as a JSON block in the
// approved document. Only recover a single explicit scope, never infer grants from prose.
function embeddedScope(plan) {
  const candidates = []
  for (const match of plan.matchAll(/^`{3}json[ \t]*\r?\n([\s\S]*?)^`{3}[ \t]*\r?$/gim)) {
    try {
      const value = JSON.parse(match[1])
      if (value && Array.isArray(value.rooms) && Array.isArray(value.tools) &&
          Array.isArray(value.goals) && Array.isArray(value.removeIds) &&
          typeof value.moveExisting === 'boolean' && typeof value.summary === 'string') candidates.push(value)
    } catch {}
  }
  return candidates.length === 1 ? candidates[0] : undefined
}
function planState(events) {
  const calls = new Map()
  let draft, approved
  for (const {type,data} of events) {
    if (type === 'plan/mode' && data.active) {
      approved = draft = undefined
      calls.clear()
    }
    if (type === 'tool/call' && data.name === 'set_edit_scope') draft = undefined
    if (type === 'tool/call' && ['set_edit_scope','exit_plan_mode'].includes(data.name))
      calls.set(data.callId, {call:data, draft})
    if (type !== 'tool/result' || data.message.isError) continue
    const entry = calls.get(data.message.toolCallId)
    if (!entry) continue
    const {call} = entry
    const text = data.message.content.filter(b=>b.type==='text').map(b=>b.text).join('')
    const args = argumentsOf(call)
    if (call.name === 'set_edit_scope' && args && text === '{"recorded":true}')
      draft = {scopeId:call.callId, scope:args}
    if (call.name === 'exit_plan_mode' && typeof args?.plan === 'string' && text.startsWith('Plan approved — plan mode exited;')) {
      const embedded = embeddedScope(args.plan)
      const source = entry.draft && embedded && !isDeepStrictEqual(embedded,entry.draft.scope) ? {} : entry.draft ?? {scopeId:call.callId, scope:embedded}
      approved = source.scope ? {id:call.callId, text:args.plan, ...source} : undefined
    }
  }
  return {draft,approved}
}
export function approvedPlan(events) {return planState(events).approved}
function requestEditor(payload, signal) {
  signal.throwIfAborted()
  if (!process.connected) throw Error('编辑器进程连接已关闭')
  const id = randomUUID()
  return new Promise((resolve, reject) => {
    const abort = () => {
      pending.delete(id)
      if (process.connected) process.send({ kind: 'scene-cancel', id }, () => {})
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    pending.set(id, (value) => {
      pending.delete(id)
      signal.removeEventListener('abort', abort)
      resolve(value)
    })
    process.send({ kind: 'scene-call', id, payload }, (error) => {
      if (!error) return
      pending.delete(id)
      signal.removeEventListener('abort', abort)
      reject(error)
    })
  })
}
export async function apply(ctx) {
  const tools = JSON.parse(await readFile(process.env.PASCAL_MANIFEST, 'utf8'))
  ctx.on('agent/created', ({ agent }) => {
    if (!agent.session.snapshotEvents().some((event) => event.type === 'plan/mode'))
      ctx.planMode.set(agent, true)
  })
  ctx.tools.register(
    {
      name: 'begin_design_plan',
      description:
        'Enter native plan mode for a new design or a change outside the last approved scope. First inspect the current scene. Continuing already approved work uses the existing plan.',
      parameters: { type: 'object', properties: {} },
      output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
      async execute(_, exec) {
        ctx.planMode.set(exec.agent, true)
        return 'Record the proposed scope with set_edit_scope, then request native plan review.'
      },
    },
  )
  ctx.tools.guard(exec => {
    if (exec.name !== 'exit_plan_mode' || !exec.agent) return
    const {draft} = planState(exec.agent.session.snapshotEvents())
    if (!draft) return '先单独调用 set_edit_scope，取得 recorded:true，再用 exit_plan_mode 提交方案。把 JSON 写进回复不会登记编辑范围。'
    const visible = embeddedScope(exec.arguments?.plan ?? '')
    if (visible && !isDeepStrictEqual(visible,draft.scope)) return '方案中的 JSON 与已登记范围不一致。请先更新 set_edit_scope，再用面向用户的文字提交计划。'
  })
  for (const tool of tools) {
    ctx.tools.register(
      {
        ...tool,
        output: {
          schema: { type: 'string' },
          render: (_, value) => [{ type: 'text', text: value }],
        },
        async execute(args, exec) {
          const session = exec.agent.session
          const planning = ctx.planMode.get(exec.agent).active
          const read = tool.name === 'inspect_scene' || tool.name === 'inspect_room'
          const plan = planning ? undefined : approvedPlan(session.snapshotEvents())
          if (!read && (tool.name === 'set_edit_scope' ? !planning : planning || !plan))
            throw Error(planning ? '计划模式中只可检查场景并调用 set_edit_scope，随后单独调用 exit_plan_mode 进入执行。' : '需要制定新的编辑范围时先调用 begin_design_plan，然后 set_edit_scope 并提交原生评审。')
          const value = await requestEditor(
            { name: tool.name, args, session: session.id, callId: exec.callId, plan },
            exec.signal,
          )
          if (value?.error) throw Error([value.error, value.detail?.error, value.available?.join('、')].filter(Boolean).join(' '))
          if (value?.success === false) throw Error(value.details?.errors?.join('；') || value.summary || '编辑器未提交此次操作。')
          return JSON.stringify(value)
        },
      },
    )
  }
}
