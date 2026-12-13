import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('official plan approval, editor tool execution and durable session resume', {
  timeout: 90000,
}, async () => {
  const home = await mkdtemp(join(tmpdir(), 'pascal-harness-test-'))
  let requests = 0,
    reviews = 0
  const outputs = [
    ['exit_plan_mode', { plan: '# 客厅\n保留现有沙发。' }],
    ['inspect_room', {}],
    null,
    null,
  ]
  const api = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks))
    const names = body.tools.map((t) => t.function.name)
    assert(!names.some((n) => ['pwsh', 'bash', 'read_image', 'run_code'].includes(n)))
    const next = outputs[requests++]
    if (next) assert(names.includes(next[0]))
    if (requests >= 3) assert.match(JSON.stringify(body.messages), /existing-sofa/)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const [delta, finish] of [
      [
        next
          ? {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: 'call' + requests,
                  type: 'function',
                  function: { name: next[0], arguments: JSON.stringify(next[1]) },
                },
              ],
            }
          : { role: 'assistant', content: '保留已有沙发' },
        null,
      ],
      [{}, next ? 'tool_calls' : 'stop'],
    ]) {
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chat',
            model: 'test',
            object: 'chat.completion.chunk',
            choices: [{ index: 0, delta, finish_reason: finish }],
          }) +
          '\n\n',
      )
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve))
  const config = {
    protocol: 'openai-chat',
    model: 'test',
    apiKey: 'test',
    baseUrl: 'http://127.0.0.1:' + api.address().port + '/v1',
  }
  async function run(resume) {
    const worker = fork(new URL('./worker.mjs', import.meta.url), [], {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    let result
    worker.send({
      kind: 'start',
      home,
      session: 'session-pascal-test',
      resume,
      execute: resume,
      config,
      tools: [
        {
          name: 'inspect_room',
          description: 'Read inventory',
          parameters: { type: 'object', properties: {} },
        },
      ],
      system: 'Design rooms',
      prompt: 'Inspect.',
    })
    await new Promise((resolve, reject) => {
      worker.on('exit', () => (result ? resolve() : reject(new Error('Worker stopped'))))
      worker.on('message', (msg) => {
        try {
          if (msg.kind === 'failed') throw new Error(msg.text)
          if (msg.kind === 'done') {
            assert.equal(msg.text, '保留已有沙发')
            result = msg
          }
          if (msg.kind === 'review') {
            reviews++
            const q = msg.payload.questions[0]
            assert.match(q.detail, /客厅/)
            worker.send({
              kind: 'reply',
              id: msg.id,
              value: { answers: [{ id: q.id, selected: [q.intent.approve] }] },
            })
          }
          if (msg.kind === 'tool')
            worker.send({ kind: 'reply', id: msg.id, value: { sofa: 'existing-sofa' } })
        } catch (e) {
          reject(e)
          if (worker.connected) worker.send({ kind: 'stop' })
        }
      })
    })
  }
  try {
    await run(false)
    await run(true)
    assert.equal(requests, 4)
    assert.equal(reviews, 1)
  } finally {
    api.closeAllConnections()
    api.close()
  }
})
