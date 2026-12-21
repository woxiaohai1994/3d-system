import { fork, type ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AI_MODEL_CATALOGS, AI_PRESETS } from '@pascal-app/editor/ai/profiles'
import { harnessToolDefinitions } from '@pascal-app/editor/ai/tools'
import { z } from 'zod'
import { getProfileStore } from './profile-store'
import { requiredOutputLimit } from './output-limit'

const attach = z.object({
  action: z.literal('attach'),
  scene: z.string().min(1).max(256),
  profileId: z.string().min(1),
  model: z.string().min(1),
  owner: z.uuid(),
  presets: z.boolean(),
  locale: z.enum(['zh-CN', 'en']).default('zh-CN'),
})
const control = z.object({
  action: z.enum(['poll', 'reply', 'release', 'check']),
  lease: z.uuid(),
  locale: z.enum(['zh-CN', 'en']).optional(),
  id: z.uuid().optional(),
  value: z.unknown().optional(),
})
export const webRequest = z.discriminatedUnion('action', [attach, control])
type Attach = z.infer<typeof attach>
type ToolCall = {
  kind: 'scene-call'
  id: string
  payload: {
    name: string
    args: Record<string, unknown>
    session: string
    callId: string
    plan?: { id: string; scopeId: string; text: string; scope: Record<string, unknown> }
  }
}
type Host = {
  appliedLocale?: string
  integration?: string
  ready: Promise<string>
  owner: string
  lease: string
  profile: string
  lastSeen: number
  queue: ToolCall[]
  child?: ChildProcess
  wake?: () => void
  closed: boolean
}
const shared = globalThis as typeof globalThis & { pascalWebHosts?: Map<string, Host> }
const hosts = (shared.pascalWebHosts ??= new Map<string, Host>())
function shutdown(host: Host) {
  host.closed = true
  host.wake?.()
  if (host.child?.connected) host.child.disconnect()
  host.child?.kill()
}
// The official client keeps its selected conversation and UI preferences per origin.
async function preferredPort(file: string): Promise<number> {
  const saved = Number(await readFile(file, 'utf8').catch(() => ''))
  if (!Number.isInteger(saved) || saved < 1024 || saved > 65535) return 0
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(0))
    probe.listen(saved, '127.0.0.1', () => probe.close(() => resolve(saved)))
  })
}
function harnessRoot() {
  const root = [resolve('harness'), resolve('../../harness')].find((p) =>
    existsSync(join(p, 'web.patch.yml')),
  )
  if (!root) throw Error('找不到 Harness Web 启动配置')
  return root
}
async function integrationVersion() {
  const root = harnessRoot()
  const [plugin, patch] = await Promise.all([
    readFile(join(root, 'web-editor.mjs')),
    readFile(join(root, 'web.patch.yml')),
  ])
  return createHash('sha256')
    .update(await readFile(join(root, 'web-locale.mjs')))
    .update(plugin)
    .update(patch)
    .update(JSON.stringify(harnessToolDefinitions))
    .digest('hex')
}
async function start(input: Attach, host: Host, predecessor?: Host) {
  const root = harnessRoot()
  const digest = createHash('sha256').update(input.scene).digest('hex')
  const home = join(
    process.env.PASCAL_DATA_DIR ?? join(homedir(), '.pascal'),
    'harness-web',
    digest,
  )
  const workspace = join(home, 'scene')
  await mkdir(workspace, { recursive: true })
  const store = getProfileStore()
  const config = store.get(input.profileId)
  const preset = AI_PRESETS.find(
    (p) =>
      p.id === config.presetId && p.baseUrl === config.baseUrl && p.protocol === config.protocol,
  )
  const available = preset
    ? (store.readCatalogs()[preset.id]?.models ?? AI_MODEL_CATALOGS[preset.id]?.models ?? [])
    : []
  const choices = [
    { id: config.model, name: config.model },
    ...available.filter((m) => m.id !== config.model),
  ]
  if (!choices.some((m) => m.id === input.model)) throw Error('该模型不属于当前配置')
  const maxTokens = await requiredOutputLimit(
    { ...config, model: input.model },
    AbortSignal.timeout(20000),
  )
  const api = {
    'openai-chat': 'openai-completions',
    anthropic: 'anthropic-messages',
    gemini: 'google-generative-ai',
  }[config.protocol]
  const provider =
    preset?.id === 'openai' || preset?.id === 'anthropic'
      ? preset.id
      : preset?.id === 'gemini'
        ? 'google'
        : 'pascal'
  const models = choices.map((m) => ({
    ...m,
    ...(m.id === input.model && maxTokens && { maxTokens }),
    ...(preset?.id === 'deepseek' && m.id === 'deepseek-flash' && { input: ['text', 'image'] }),
    ...(api === 'openai-completions' &&
      /deepseek/i.test(m.id) && { compat: { thinkingFormat: 'deepseek' } }),
  }))
  const routes = {
    [provider]: { api, baseURL: config.baseUrl, apiKeyEnv: 'PASCAL_MODEL_KEY', models },
  }
  const ignored = new Set([
    'ask_user',
    'confirm_preview',
    'reject_preview',
    'propose_placement',
    ...(!input.presets ? ['save_room_preset', 'insert_room_preset'] : []),
  ])
  const manifest = [
    {
      name: 'inspect_scene',
      description:
        'Read the live editor floor, geometry, installed plugin actions, room inventory and asset catalog. Call before designing or resuming.',
      parameters: { type: 'object', properties: {} },
    },
    ...harnessToolDefinitions.filter((t) => !ignored.has(t.name)),
  ]
  const manifestPath = join(home, 'scene-tools.json'),
    patchPath = join(home, 'scene.patch.yml')
  await writeFile(manifestPath, JSON.stringify(manifest))
  const patch = (await readFile(join(root, 'web.patch.yml'), 'utf8')).replace(
    '!!js process.env.PASCAL_PLUGIN',
    JSON.stringify(pathToFileURL(join(root, 'web-editor.mjs')).href),
  )
  await writeFile(patchPath, patch.replace('!!js process.env.PASCAL_LOCALE_PLUGIN', JSON.stringify(pathToFileURL(join(root, 'web-locale.mjs')).href)))
  if (host.closed) throw Error('场景连接已关闭')
  const portFile = join(home, 'loopback-port')
  if (predecessor?.child) {
    const previousUrl = await predecessor.ready.catch(() => '')
    if (previousUrl) await writeFile(portFile, new URL(previousUrl).port)
    const child = predecessor.child
    if (child.exitCode === null && child.signalCode === null)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2500)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
  }
  const port = await preferredPort(portFile)
  const child = fork(
    /* turbopackIgnore: true */ join(root, 'node_modules/@deepseek-ai/dsh/lib/bin.js'),
    [
      '--profile',
      'web',
      '--patch',
      patchPath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--no-open',
    ],
    {
      cwd: workspace,
      execPath: join(
        root,
        'node_modules/node/bin',
        process.platform === 'win32' ? 'node.exe' : 'node',
      ),
      execArgv: [],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        NODE_OPTIONS: '',
        DSH_HOME: home,
        DSH_AGENTS_HOME: join(home, 'agents'),
        DSH_TELEMETRY_DISABLED: '1',
        PASCAL_UI_LOCALE: input.locale === 'en' ? 'en' : 'zh',
        PASCAL_MANIFEST: manifestPath,
        PASCAL_MODEL: input.model,
        PASCAL_PROVIDER: provider,
        PASCAL_ROUTES: JSON.stringify(routes),
        PASCAL_MODEL_KEY: config.apiKey,
      },
    },
  )
  host.child = child
  const expire = setInterval(() => {
    if (Date.now() - host.lastSeen > 180000) shutdown(host)
  }, 30000)
  expire.unref()
  child.once('exit', () => {
    clearInterval(expire)
    host.closed = true
    host.wake?.()
    if (hosts.get(input.scene) === host) hosts.delete(input.scene)
  })
  child.on('message', (msg: ToolCall | { kind: 'scene-cancel'; id: string } | { kind: 'locale-applied'; locale: string }) => {
    if (msg.kind === 'locale-applied') {
      host.appliedLocale = msg.locale
      return
    }
    if (msg.kind === 'scene-call') host.queue.push(msg)
    if (msg.kind === 'scene-cancel') host.queue = host.queue.filter((c) => c.id !== msg.id)
    host.wake?.()
  })
  // Startup URLs contain a short-lived login credential. Never forward process logs to the browser.
  child.stderr?.resume()
  return new Promise<string>((ok, fail) => {
    let line = ''
    const timer = setTimeout(() => {
      shutdown(host)
      fail(Error('Harness Web 启动超时'))
    }, 80000)
    child.once('error', () => {
      clearTimeout(timer)
      fail(Error('无法启动 Harness Web'))
    })
    child.once('exit', () => {
      clearTimeout(timer)
      fail(Error('Harness Web 进程已退出'))
    })
    child.stdout?.on('data', (chunk: Buffer) => {
      line += chunk.toString()
      const lines = line.split(/\r?\n/)
      line = lines.pop() ?? ''
      for (const row of lines) {
        const url = /dsh web:\s*(http:\/\/127\.0\.0\.1:\d+\/\S*)/.exec(row)?.[1]
        if (url) {
          clearTimeout(timer)
          void writeFile(portFile, new URL(url).port).catch(() => {})
          ok(url)
        }
      }
    })
  })
}
export async function webHarness(input: z.infer<typeof webRequest>) {
  if (input.action === 'attach') {
    const integration = await integrationVersion()
    let predecessor: Host | undefined
    const selection = JSON.stringify([
      input.profileId,
      input.model,
      input.presets,
      getProfileStore().list().revision,
    ])
    let host = hosts.get(input.scene)
    if (host && !host.closed && host.owner !== input.owner && Date.now() - host.lastSeen < 20000)
      throw Error('此场景已有活动的 Harness 编辑器')
    if (host && (host.closed || host.profile !== selection || host.integration !== integration)) {
      predecessor = host
      shutdown(host)
      host = undefined
    }
    if (!host) {
      host = {
        integration,
        ready: Promise.resolve(''),
        owner: input.owner,
        lease: randomUUID(),
        profile: selection,
        lastSeen: Date.now(),
        closed: false,
        queue: [],
      }
      hosts.set(input.scene, host)
      host.ready = start(input, host, predecessor).catch((e) => {
        if (hosts.get(input.scene) === host) hosts.delete(input.scene)
        throw e
      })
    } else {
      host.owner = input.owner
      host.lease = randomUUID()
      host.wake?.()
    }
    host.lastSeen = Date.now()
    const lease = host.lease
    return { url: await host.ready, lease }
  }
  const host = [...hosts.values()].find((h) => h.lease === input.lease && !h.closed)
  if (!host) throw Error('Harness 编辑器连接已结束')
  if (input.action === 'poll' && input.locale && host.child?.connected) {
    const locale = input.locale === 'en' ? 'en' : 'zh'
    if (host.appliedLocale !== locale) host.child.send({ kind: 'set-locale', locale }, () => {})
  }
  if (input.action === 'release') {
    host.lastSeen = 0
    host.owner = ''
    host.lease = randomUUID()
    host.wake?.()
    return { ok: true }
  }
  host.lastSeen = Date.now()
  if (
    input.action === 'poll' &&
    !host.queue.length &&
    host.integration !== (await integrationVersion())
  )
    return { reconnect: true }
  if (input.action === 'check') return { active: !!input.id && host.queue[0]?.id === input.id }
  if (input.action === 'reply') {
    if (input.id && host.queue[0]?.id === input.id && host.child?.connected) {
      host.queue.shift()
      host.child.send({ kind: 'scene-reply', id: input.id, value: input.value }, () => {})
    }
    return { ok: true }
  }
  if (!host.queue.length)
    await new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer)
        if (host.wake === wake) host.wake = undefined
        resolve()
      }
      const timer = setTimeout(wake, 5000)
      host.wake = wake
    })
  if (host.closed || host.lease !== input.lease) throw Error('场景连接已更换')
  return { call: host.queue[0] ?? null }
}
