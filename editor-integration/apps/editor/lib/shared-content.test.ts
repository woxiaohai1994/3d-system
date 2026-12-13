import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GET as presets, PUT as savePresets } from '../app/api/light-presets/route'
import { GET as asset, PUT as saveAsset } from '../app/api/scene-assets/[id]/route'

const base = 'http://127.0.0.1:3002'
const previous = { ...process.env }
let temp: string
beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), 'pascal-sharing-'))
  process.env.PASCAL_DATA_DIR = temp
  delete process.env.PASCAL_DB_PATH
  delete process.env.PASCAL_SCENE_API_TOKEN
})
afterEach(async () => {
  for (const key of ['PASCAL_DATA_DIR', 'PASCAL_DB_PATH', 'PASCAL_SCENE_API_TOKEN']) {
    if (previous[key] === undefined) delete process.env[key]
    else process.env[key] = previous[key]
  }
  await rm(temp, { recursive: true, force: true })
})

test('shared attachments survive retries and conflicting content cannot replace them', async () => {
  const context = { params: Promise.resolve({ id: '1234567890abcdef' }) }
  const url = base + '/api/scene-assets/1234567890abcdef'
  const write = (body: string) =>
    saveAsset(
      new Request(url, {
        method: 'PUT',
        headers: { Origin: base },
        body,
      }),
      context,
    )
  expect((await write('scene reference')).status).toBe(204)
  expect((await write('scene reference')).status).toBe(204)
  expect((await write('other reference')).status).toBe(409)
  const response = await asset(new Request(url), context)
  expect(await response.text()).toBe('scene reference')
})

test('preset changes require the current shared revision', async () => {
  const url = base + '/api/light-presets'
  const first = presets(new Request(url))
  const revision = first.headers.get('etag')!
  const body = JSON.stringify({
    colors: [],
    effects: [
      {
        id: 'test',
        zh: '测试',
        en: 'Test',
        patch: { brightness: 1, effect: 'steady', effectSpeed: 1 },
      },
    ],
  })
  const write = () =>
    savePresets(
      new Request(url, {
        method: 'PUT',
        headers: { origin: base, 'If-Match': revision },
        body,
      }),
    )
  expect((await write()).status).toBe(204)
  expect((await write()).status).toBe(409)
  expect((await presets(new Request(url)).json()).effects[0].id).toBe('test')
})
