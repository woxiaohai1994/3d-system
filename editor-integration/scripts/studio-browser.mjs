import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { SiteNode, BuildingNode, LevelNode, WallNode } from '@pascal-app/core'

const base = process.argv[2],
  out = resolve(process.argv[3] || '.integration-audit/studio')
assert.match(base || '', /^http:\/\/127\.0\.0\.1:\d+$/)
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, locale: 'zh-CN' })
page.setDefaultTimeout(25000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('dialog', async (d) => {
  errors.push(d.message())
  await d.dismiss()
})
const frame = page.frameLocator('iframe[title="栎庭片场"]')
const click = (id) => frame.locator('#' + id).click()
const wait = (ms) => page.waitForTimeout(ms)
const snap = (name) => page.screenshot({ path: resolve(out, name + '.jpg'), quality: 80 })
const open = async () => {
  await page
    .getByRole('button', { name: /^(片场|Studio)$/ })
    .first()
    .click({ timeout: 90000 })
  await frame.locator('#tripod').waitFor()
  await wait(900)
}
const nodes = [
  SiteNode.parse({ id: 'site_studio', children: ['building_studio'] }),
  BuildingNode.parse({
    id: 'building_studio',
    parentId: 'site_studio',
    children: ['level_studio'],
  }),
  LevelNode.parse({ id: 'level_studio', parentId: 'building_studio', children: ['wall_studio'] }),
  WallNode.parse({ id: 'wall_studio', parentId: 'level_studio', start: [-4, -3], end: [4, -3] }),
]
const graph = {
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootNodeIds: ['site_studio'],
}
try {
  const response = await page.request.post(base + '/api/scenes', {
    data: { name: '片场验收 · 双机位', graph },
    headers: { origin: base },
  })
  assert.equal(response.status(), 201, await response.text())
  const { id } = await response.json()
  const read = async () => {
    const res = await page.request.get(base + '/api/scenes/' + id)
    return (await res.json()).graph.nodes.site_studio.studio
  }
  const saved = async (predicate) => {
    for (let n = 0; n < 40; n++) {
      const s = await read()
      if (s && predicate(s)) return s
      await wait(300)
    }
    throw Error('Project save timeout')
  }
  await page.goto(base + '/scene/' + id, { waitUntil: 'domcontentloaded' })
  await open()
  // Late material uploads can change a pixel comparison between two identical poses.
  if (!(await frame.locator('#clay').evaluate((el) => el.classList.contains('on'))))
    await click('clay')
  await wait(800)
  const r = await frame.locator('#view').boundingBox()
  const signature = () =>
    frame.locator('#view').evaluate((el) => {
      const c = document.createElement('canvas')
      c.width = 128
      c.height = 72
      c.getContext('2d').drawImage(el, 0, 0, c.width, c.height)
      return c.toDataURL()
    })
  const navigateWhilePicking = async (which, button) => {
    const lens = which.startsWith('lens') ? frame.locator('#lensMap') : null
    const beforeLens = lens && (await lens.evaluate((c) => c.toDataURL()))
    const before = await signature()
    await snap(which + '-' + button + '-start')
    await click(which)
    await wait(180)
    const rect = await frame.locator('#view').boundingBox()
    const x = rect.x + rect.width * 0.6,
      y = rect.y + rect.height * 0.39
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x + 58, y + 21, { steps: 6 })
    await page.mouse.up({ button })
    await wait(300)
    assert.ok(await frame.locator('#pickLabel').isVisible(), 'drag selected a target')
    const moved = await signature()
    assert.notEqual(moved, before, 'drag did not adjust the view')
    await page.mouse.wheel(0, 170)
    await wait(350)
    assert.notEqual(await signature(), moved, 'wheel did not change the lens')
    await page.keyboard.press('Escape')
    await wait(350)
    assert.ok(await frame.locator('#pickLabel').isHidden())
    await snap(which + '-' + button + '-end')
    if (lens) {
      assert.ok(
        beforeLens === (await lens.evaluate((c) => c.toDataURL())),
        'temporary view leaked into the composition path',
      )
      assert.ok(await frame.locator('#undoTune').isDisabled(), 'browsing created an edit')
    } else assert.ok((await signature()) === before, 'temporary view leaked into the shot')
    console.log('Navigation passed', which, button)
  }
  assert.ok(
    (await frame.locator('#badge').isHidden()) && (await frame.locator('#lensMarks').isHidden()),
  )
  const initial = await signature()
  await page.mouse.click(r.x + r.width * 0.25, r.y + r.height * 0.8)
  await wait(750)
  assert.ok((await signature()) === initial, 'a click moved the camera')
  await navigateWhilePicking('pointFollow', 'left')
  await navigateWhilePicking('pointLook', 'right')
  await click('pointLook')
  const wx = r.x + r.width * 0.64,
    wy = r.y + r.height * 0.35
  const outline = frame.locator('#targetOutline')
  await page.mouse.move(wx, wy)
  await outline.waitFor({ state: 'visible' })
  assert.equal(await frame.locator('#targetCursor').textContent(), '墙面')
  const blue = await outline.evaluate((layer) => {
    const data = layer.getContext('2d').getImageData(0, 0, layer.width, layer.height).data
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 24 && data[i + 2] > data[i] + 55) count++
    }
    return count
  })
  assert.ok(blue > 20, 'expected visible hover edges')
  await snap('hover')
  await page.mouse.move(8, 8)
  await outline.waitFor({ state: 'hidden' })
  await page.mouse.move(wx, wy)
  await outline.waitFor({ state: 'visible' })
  await page.mouse.click(wx, wy)
  await outline.waitFor({ state: 'hidden' })
  await frame.locator('.frameHandle:visible').first().waitFor()
  await click('unLook')
  await click('tripod')
  await page.mouse.move(r.x + 440, r.y + 270)
  await page.mouse.down()
  await page.mouse.move(r.x + 512, r.y + 290, { steps: 8 })
  await page.mouse.up()
  await click('tripod')
  const beforePlacement = await signature()
  await click('addCast')
  await wait(450)
  assert.ok((await signature()) === beforePlacement, 'adding a performer reset the camera')
  await page.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.59)
  await wait(400)
  await navigateWhilePicking('pointFollow', 'right')
  await click('record')
  await page.keyboard.down('w')
  await wait(1600)
  await page.keyboard.up('w')
  await wait(500)
  await click('record')
  await frame.locator('.previewTile').nth(1).waitFor()
  await wait(500)
  await snap('take')
  const colors = await frame
    .locator('#view, .rigCard canvas, .previewTile img')
    .evaluateAll(async (items) =>
      Promise.all(
        items.map(async (item) => {
          if (item.tagName === 'IMG') await item.decode()
          const c = document.createElement('canvas')
          c.width = 160
          c.height = 90
          const ctx = c.getContext('2d')
          ctx.drawImage(item, 0, 0, 160, 90)
          const bytes = ctx.getImageData(0, 0, 160, 90).data
          const unique = new Set()
          let signature = 0
          for (let i = 0; i < bytes.length; i += 4) {
            unique.add(bytes[i] * 65536 + bytes[i + 1] * 256 + bytes[i + 2])
            signature += bytes[i] * (i + 1)
          }
          return { colors: unique.size, signature }
        }),
      ),
    )
  console.log('Rendered views', colors)
  assert.equal(colors.length, 5)
  assert.ok(colors.every((c) => c.colors > 8))
  assert.equal(new Set(colors.map((c) => c.signature)).size, 5)
  await click('returnEditor')
  const a = await saved((s) => s.shots.length === 2)
  assert.equal(a.rigs.length, 2)
  assert.equal(a.actors.length, 1)
  assert.equal(a.shots[0].take, a.shots[1].take)
  assert.notDeepEqual(a.shots[0].keys, a.shots[1].keys)
  const frames = a.actors[0].frames
  assert.ok(Math.abs(frames.at(-1).z - frames[0].z) > 0.1)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open()
  await frame.locator('.previewTile').first().click()
  await click('quickAdd')
  await click('tune')
  await wait(450)
  await navigateWhilePicking('lensPickLook', 'left')
  await frame.locator('#focal').evaluate((e) => {
    e.value = 38
    e.dispatchEvent(new Event('input', { bubbles: true }))
    e.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click('pinView')
  await snap('composition')
  await click('keepTune')
  await click('quickAdd')
  await click('edit')
  await snap('edit')
  const download = page.waitForEvent('download', { timeout: 150000 })
  await click('export')
  const file = resolve(out, 'movie.mp4')
  await (await download).saveAs(file)
  const movie = await page.evaluate(
    async (b64) => {
      const v = document.createElement('video')
      v.src = 'data:video/mp4;base64,' + b64
      await new Promise((yes, no) => {
        v.onloadeddata = yes
        v.onerror = no
      })
      const ctx = document.createElement('canvas').getContext('2d')
      const sample = async (seconds) => {
        await new Promise((r) => {
          v.onseeked = r
          v.currentTime = seconds
        })
        ctx.drawImage(v, 0, 0, 160, 90)
        const a = ctx.getImageData(0, 0, 160, 90).data
        return a.reduce((n, x) => n + x, 0)
      }
      return {
        width: v.videoWidth,
        height: v.videoHeight,
        duration: v.duration,
        first: await sample(0.1),
        last: await sample(v.duration - 0.1),
      }
    },
    (await readFile(file)).toString('base64'),
  )
  assert.equal(movie.width, 1280)
  assert.equal(movie.height, 720)
  assert.notEqual(movie.first, movie.last)
  const b = await saved((s) => s.clips.length === 2)
  assert.deepEqual(b.rigs, a.rigs)
  assert.deepEqual(b.shots[1], a.shots[1])
  assert.deepEqual(b.clips[0].shot, a.shots[0])
  assert.ok(b.clips[1].shot.version)
  assert.ok(Math.abs(movie.duration - b.clips.reduce((n, c) => n + c.b - c.a, 0)) < 0.035)
  await click('startCuts')
  await wait(370)
  await frame.locator('#monitors button').nth(1).click()
  await wait(440)
  if (await frame.locator('#finishCuts').isVisible()) await click('finishCuts')
  await click('returnEditor')
  const c = await saved((s) => s.clips.length >= 4)
  assert.notEqual(c.clips[2].shot.id, c.clips[3].shot.id)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open()
  await click('edit')
  await frame.locator('#reel button').nth(3).waitFor()
  assert.equal(await frame.locator('#reel button').count(), c.clips.length)
  await wait(700)
  await snap('cuts')
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      id,
      shots: c.shots.length,
      rigs: c.rigs.length,
      clips: c.clips.length,
      frames: frames.length,
      movie,
      errors,
    }),
  )
} catch (e) {
  console.error(errors)
  await snap('failure')
  throw e
} finally {
  await browser.close()
}
