export const name = 'pascal-editor'
export const inject = ['tools', 'planMode']

async function host(path, body, signal) {
  const response = await fetch(process.env.PASCAL_BRIDGE + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + process.env.PASCAL_BRIDGE_KEY },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}

export async function apply(ctx) {
  const manifest = await host('/manifest', {})
  let allowed = new Set(JSON.parse(process.env.PASCAL_ALLOWED_ACTIONS ?? '[]'))
  for (const tool of manifest) {
    ctx.tools.register(
      {
        ...tool,
        output: {
          schema: { type: 'string' },
          render: (_, value) => [{ type: 'text', text: value }],
        },
        async execute(args, exec) {
          const result = await host(
            '/tool',
            { name: tool.name, args, callId: exec.callId },
            exec.signal,
          )
          if (tool.name === 'set_edit_scope' && result?.recorded) allowed = new Set(args.tools)
          return JSON.stringify(result)
        },
      },
      {
        when: ({ agent }) => {
          if (!agent || tool.name === 'inspect_room') return true
          const planning = ctx.planMode.get(agent).active
          if (planning) return tool.name === 'set_edit_scope'
          return (
            tool.name === 'set_room_goal' ||
            tool.name === 'batch_operations' ||
            allowed.has(tool.name)
          )
        },
      },
    )
  }
}
