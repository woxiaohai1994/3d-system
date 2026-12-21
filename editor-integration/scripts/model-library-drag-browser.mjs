import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.EDITOR_URL ?? 'http://127.0.0.1:3002'
const output = '../outputs/catalog/s41'
await mkdir(output, { recursive: true })
const { scenes } = await (await fetch(`${base}/api/scenes?limit=500`)).json()
const scene = scenes.find((s) => s.nodeCount === 0)
assert(scene, '需要一个空场景作为测试底图。所有保存请求均在浏览器内拦截。')
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const context = await browser.newContext({
  viewport: { width: 1540, height: 950 },
  locale: 'zh-CN',
  serviceWorkers: 'block',
})
let nodes = {}
const errors = []
const results = []
await context.route('**/*', (route) => {
  const req = route.request()
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue()
  if (req.method() !== 'PUT' || !req.url().endsWith(`/api/scenes/${scene.id}`)) return route.abort()
  nodes = req.postDataJSON().graph.nodes
  return route.fulfill({
    json: {
      ...scene,
      version: Number(req.headers()['if-match']) + 1,
      nodeCount: Object.keys(nodes).length,
    },
  })
})
const page = await context.newPage()
page.on('pageerror', (error) => errors.push(error.message))
const wait = (ms) => page.waitForTimeout(ms)
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const shot = (name) => page.screenshot({ path: `${output}/${name}.jpg`, quality: 85 })
const items = () =>
  Object.values(nodes).filter((n) => n.type === 'item' && !n.metadata?.isTransient)
async function check(label, count) {
  await wait(1150)
  for (
    let i = 0;
    i < 50 &&
    (items().length !== count || Object.values(nodes).some((n) => n.metadata?.isTransient));
    i++
  )
    await wait(200)
  assert.equal(items().length, count, label)
  assert(!Object.values(nodes).some((n) => n.metadata?.isTransient), label)
  results.push({ label, count })
  console.log(label, count)
}
async function card(name) {
  await page.getByLabel('搜索模型', { exact: true }).fill(name)
  const model = button('放置：' + name)
  await model.scrollIntoViewIfNeeded()
  return model
}
async function hold(name, x, y, steps = 12) {
  const box = await (await card(name)).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 32)
  await page.mouse.down()
  await page.mouse.move(x, y, { steps })
}
async function drag(...args) {
  await hold(...args)
  await page.mouse.up()
}

try {
  await page.goto(`${base}/scene/${scene.id}`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.locator('[data-pascal-viewer-3d] canvas').first().waitFor({ timeout: 60000 })
  await button('模型库').click()
  await page.keyboard.press('Escape')
  const shrub = '红果冬青灌丛'
  await drag(shrub, 755, 558, 1)
  await check('首次快速拖入', 1)
  const first = items()[0]
  assert.equal(first.asset.name, shrub)
  assert(Math.hypot(first.position[0], first.position[2]) > 1)
  await shot('first')
  await page.keyboard.press('ControlOrMeta+z')
  await check('一次撤销', 0)
  await (await card(shrub)).click()
  await page.mouse.move(755, 558, { steps: 12 })
  await wait(400)
  await page.mouse.click(755, 558)
  await check('原点击放置', 1)
  const second = items()[0]
  assert.equal(first.parentId, second.parentId)
  assert(first.position.every((value, i) => Math.abs(second.position[i] - value) < 0.001))
  await hold('修剪黄杨球', 755, 558)
  await wait(350)
  await shot('collision')
  await page.mouse.up()
  await check('重叠拒绝', 1)
  await drag('壁灯', 1130, 580)
  await check('壁灯缺墙', 1)
  await drag('吊篮常绿蕨', 1130, 580)
  await check('吊篮缺顶', 1)
  await hold('蓝羊茅草丘', 1130, 580)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await check('Esc 后立刻松手', 1)
  await hold('修剪黄杨球', 1130, 580)
  await page.mouse.move(125, 460, { steps: 6 })
  await page.mouse.up()
  await check('拖回原卡', 1)
  await button('管理模型').click()
  const view = button('查看资料：修剪黄杨球')
  const rect = await view.boundingBox()
  await page.mouse.move(rect.x + 30, rect.y + 30)
  await page.mouse.down()
  await page.mouse.move(1130, 580, { steps: 8 })
  await page.mouse.up()
  await check('管理模式不放置', 1)
  await button('完成管理').click()
  await button('展开模型库').click()
  await drag('修剪黄杨球', 1130, 580)
  await check('展开模型库拖放', 2)
  await button('二维').click()
  await wait(500)
  await drag('蓝羊茅草丘', 610, 686, 1)
  await check('二维', 3)
  await shot('plan')
  await button('分屏').click()
  await wait(600)
  const canvas = await page.locator('[data-pascal-viewer-3d] canvas').first().boundingBox()
  await drag('白色波斯菊', canvas.x + canvas.width * 0.55, canvas.y + canvas.height * 0.7)
  await check('分屏三维', 4)
  await shot('split')
  assert.deepEqual(errors, [])
  await writeFile(
    `${output}/summary.json`,
    JSON.stringify({ results, drag: first.position, click: second.position, errors }, null, 2),
  )
} catch (error) {
  await shot('failure')
  console.error(errors)
  throw error
} finally {
  await browser.close()
}
