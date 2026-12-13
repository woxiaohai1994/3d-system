import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const key = randomUUID()
const pending = new Map()
let harness, server, closing, sessionId
async function close() {
  if (closing) return closing
  closing = (async () => {
    for (const reply of pending.values()) reply({ error: '运行已停止' })
    server?.closeAllConnections()
    server?.close()
    try {
      await harness?.close()
    } finally {
      if (process.connected) process.disconnect()
      process.exit(0)
    }
  })()
  return closing
}
process.on('disconnect', close)
process.on('message', async (msg) => {
  if (msg.kind === 'stop') return close()
  if (msg.kind === 'reply') {
    pending.get(msg.id)?.(msg)
    return
  }
  if (msg.kind === 'steer' && harness && sessionId) {
    try {
      await harness.client.prompt(sessionId, [{ type: 'text', text: msg.text }])
    } catch {
      if (process.connected) process.send({ kind: 'failed', text: '运行中消息未送达' })
    }
    return
  }
  if (msg.kind !== 'start' || server) return
  try {
    await mkdir(msg.home, { recursive: true })
    server = createServer(async (req, res) => {
      if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + key) {
        res.writeHead(403).end()
        return
      }
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const payload = JSON.parse(Buffer.concat(chunks).toString())
        if (req.url === '/manifest') {
          res.end(JSON.stringify(msg.tools))
          return
        }
        if (req.url !== '/tool') {
          res.writeHead(404).end()
          return
        }
        const id = randomUUID()
        const reply = await new Promise((resolve) => {
          pending.set(id, resolve)
          res.once('close', () => {
            pending.delete(id)
            resolve({ error: '连接已关闭' })
          })
          process.send({ kind: req.url.slice(1), id, payload })
        })
        pending.delete(id)
        if (reply.error) res.writeHead(400).end(reply.error)
        else res.end(JSON.stringify(reply.value))
      } catch {
        res.writeHead(400).end('Invalid bridge request')
      }
    })
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve),
    )
    const patch = join(msg.home, 'editor.patch.yml')
    const template = await readFile(new URL('./editor.patch.yml', import.meta.url), 'utf8')
    await writeFile(
      patch,
      template.replace(
        '!!js process.env.PASCAL_PLUGIN',
        JSON.stringify(new URL('./editor-plugin.mjs', import.meta.url).href),
      ),
    )
    const config = msg.config
    const api = {
      'openai-chat': 'openai-completions',
      anthropic: 'anthropic-messages',
      gemini: 'google-generative-ai',
    }[config.protocol]
    const thinking =
      config.thinking === 'on' ? 'high' : config.thinking === 'max' ? 'xhigh' : config.thinking
    const model = {
      id: config.model,
      name: config.model,
      ...(msg.maxTokens && { maxTokens: msg.maxTokens }),
      reasoningEfforts: { off: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' },
    }
    const route = {
      api,
      baseURL: config.baseUrl,
      apiKeyEnv: 'PASCAL_MODEL_KEY',
      models: [model],
      ...(api === 'openai-completions' &&
        /deepseek/i.test(config.model) && { compat: { thinkingFormat: 'deepseek' } }),
    }
    harness = new DeepSeekHarness({
      profile: 'sdk-minimal',
      provider: 'pascal',
      model: config.model,
      dshHome: msg.home,
      cwd: msg.home,
      processCwd: msg.home,
      initializeTimeoutMs: 60000,
      patches: [patch],
      ...(thinking && thinking !== 'auto' && { reasoningEffort: thinking }),
      onUserQuestion: async (request, { signal }) =>
        new Promise((resolve, reject) => {
          const id = request.requestId
          const abort = () => {
            pending.delete(id)
            reject(signal.reason)
          }
          signal.addEventListener('abort', abort, { once: true })
          pending.set(id, (response) => {
            signal.removeEventListener('abort', abort)
            resolve(response.value ?? { cancelled: true })
          })
          process.send({ kind: 'review', id, payload: request })
        }),
      env: {
        ...process.env,
        PASCAL_ALLOWED_ACTIONS: JSON.stringify(msg.actions ?? []),
        PASCAL_ROUTES: JSON.stringify({ pascal: route }),
        PASCAL_MODEL_KEY: config.apiKey,
        PASCAL_BRIDGE: 'http://127.0.0.1:' + server.address().port,
        PASCAL_BRIDGE_KEY: key,
        DSH_SYSTEM_PROMPT: msg.system,
      },
    })
    const session = msg.resume
      ? await harness.resumeSession(msg.session)
      : harness.session(msg.session)
    sessionId = session.id
    const mode = await session.run(msg.execute ? '/plan off' : '/plan')
    if (mode.finishReason === 'error') throw new Error(mode.finalResponse)
    const result = await session.run([{ type: 'text', text: msg.prompt }], {
      onNotification(note) {
        const event = note.params.event
        if (note.method !== 'session.event') return
        if (event?.type === 'step/start') process.send({ kind: 'progress' })
        if (event?.type === 'assistant/message' && event.data.usage)
          process.send({
            kind: 'usage',
            tokens:
              event.data.usage.totalTokens ??
              event.data.usage.inputTokens + event.data.usage.outputTokens,
          })
      },
    })
    await harness.close()
    process.send({ kind: 'done', text: result.finalResponse, reason: result.finishReason })
  } catch (error) {
    if (process.connected)
      process.send({
        kind: 'failed',
        text: String(error.message)
          .replaceAll(msg.config?.apiKey || key, '[credential]')
          .slice(0, 1200),
      })
  } finally {
    await close()
  }
})
