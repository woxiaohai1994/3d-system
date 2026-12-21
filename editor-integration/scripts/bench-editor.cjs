const { chromium } = require(process.cwd() + '/node_modules/playwright'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const url = process.env.BASE || 'http://127.0.0.1:3002',
  id = process.argv[3] || '12243d09b333',
  out = process.argv[2]
const runSwitches = process.env.SWITCH !== '0'
const profileFrames = process.env.PROFILE_FRAMES === '1'
assert(out, '需要指定输出目录')
fs.mkdirSync(out, { recursive: true })
;(async () => {
  const original = await (await fetch(url + '/api/scenes/' + id)).json()
  assert(original.graphHash && original.version != null, '场景未就绪')
  const b = await chromium.launch({ channel: 'chrome', headless: !process.env.WINDOW })
  try {
    const p = await b.newPage({
      viewport: {
        width: Number(process.env.WIDTH || 1500),
        height: Number(process.env.HEIGHT || 950),
      },
      locale: 'zh-CN',
      serviceWorkers: 'block',
    })
    const bad = [],
      writes = []
    p.on('response', (r) => {
      if (r.url().split('?')[0].endsWith('.glb') && r.status() >= 400)
        bad.push('GLB ' + r.status() + ' ' + new URL(r.url()).pathname)
    })
    p.on('pageerror', (e) => {
      console.log('pageerror', e.stack?.slice(0, 850))
      bad.push(e.message)
    })
    p.on('console', (m) => {
      if (
        /White model warmup stopped|GPUValidationError|Error while|Failed to set up|device lost|THREE.*error|ErrorBoundary caught|Render pass failed|WebGPU uncaptured/i.test(
          m.text(),
        )
      )
        bad.push(m.text().slice(0, 240))
    })
    await p.route('**/*', async (r) => {
      const q = r.request(),
        u = new URL(q.url())
      if (u.origin !== url) return r.abort()
      if (!['GET', 'HEAD'].includes(q.method())) {
        writes.push([q.method(), u.pathname])
        return r.fulfill({ json: u.pathname === '/api/scenes/' + id ? original : {} })
      }
      return r.continue()
    })
    await p.addInitScript(() => {
      const t = () => Math.round(performance.now()),
        d = (window.__load = {
          marks: {},
          long: [],
          frames: [],
          shaders: 0,
          pipes: 0,
          asyncPipes: 0,
          slow: [],
          spans: [],
          raf: [],
        })
      const m = (k) => {
        if (d.marks[k] == null) d.marks[k] = t()
      }
      new PerformanceObserver((list) =>
        list
          .getEntries()
          .forEach((e) => d.long.push([Math.round(e.startTime), Math.round(e.duration)])),
      ).observe({ type: 'longtask', buffered: true })
      performance.setResourceTimingBufferSize(7000)
      let shown = false
      new MutationObserver(() => {
        const loader = document.querySelector('[class*="pascal-loader-"]')
        if (loader) {
          m('cover')
          shown = true
        }
        if (document.querySelector('canvas')) m('canvas')
        if (shown && !loader && document.querySelector('canvas') && d.frames.length) {
          m('ready')
          requestAnimationFrame(() => requestAnimationFrame(() => m('visible')))
        }
      }).observe(document, { childList: true, subtree: true })
      let frame = 0
      requestAnimationFrame(function tick(t) {
        frame = t
        d.raf.push(Math.round(t))
        requestAnimationFrame(tick)
      })
      if (!window.GPUDevice) return
      const wrap = (cls, key, fn) => {
        const orig = cls.prototype[key]
        cls.prototype[key] = function (...args) {
          const start = t()
          const val = orig.apply(this, args)
          const elapsed = t() - start
          if (elapsed >= 6) d.slow.push([start, elapsed, key, args[0]?.label?.slice(0, 70)])
          fn?.(this, start, args, val)
          return val
        }
      }
      wrap(GPUAdapter, 'requestDevice', (_, t, a, v) => {
        m('gpu')
        v.then(() => m('device'))
      })
      wrap(GPUDevice, 'createShaderModule', () => {
        m('shader')
        d.shaders++
      })
      wrap(GPUDevice, 'createRenderPipeline', () => d.pipes++)
      wrap(GPUDevice, 'createRenderPipelineAsync', () => d.asyncPipes++)
      wrap(GPUQueue, 'submit')
      wrap(GPUQueue, 'writeBuffer')
      wrap(GPUQueue, 'writeTexture')
      wrap(GPUDevice, 'createTexture')
      wrap(GPUCanvasContext, 'getCurrentTexture', (c, st) => {
        if (c.canvas.width < 650 || d.frames.at(-1)?.[0] === frame) return
        m('first')
        d.frames.push([frame, st, d.shaders, d.pipes])
      })
    })
    if (runSwitches && process.env.OAK_LOCAL_RELEASE) {
      // Hook only the two store consumers in an isolated browser. No debug API in release builds.
      const chunks = 'apps/editor/build/' + process.env.OAK_LOCAL_RELEASE + '/static/chunks/'
      const replacements = new Map()
      for (const file of fs.readdirSync(chunks).filter((name) => name.endsWith('.js'))) {
        const source = fs.readFileSync(chunks + file, 'utf8')
        let body = source.replace(
          /([\w$]+\.useEnvironmentStore)\.getState\(\)\.environmentEnabled/g,
          (_, store) => '(window.env=' + store + ').getState().environmentEnabled',
        )
        if (profileFrames) {
          body = body.replace(
            /[\w$]+\(("(?:frame-cpu|render-encode)"),(?=\(\)=>)/g,
            'window.timeViewerSample($1,',
          )
        }
        if (source.includes('.installWhiteModel')) {
          body = body
            .replace(
              /(dirtyNodes:[\w$]+,nodes:[\w$]+,rootNodeIds:[\w$]+\}=)([\w$]+\.useScene)\.getState\(\)/g,
              '$1(window.sc=$2).getState()',
            )
            .replace(
              /(\.installWhiteModel\)\([\w$]+,)([\w$]+\.default)\.getState\)/g,
              '$1(window.viewer=$2).getState)',
            )
            .replace(
              /([\w$]+)(\.setRenderObjectFunction\(\(([\w$]+),([\w$]+),[^)]*\)=>\{)/g,
              '$1$2if(!window.world&&$4.__r3f&&$4.isScene&&$4.getObjectByName("scene-renderer")){window.world=$4;window.renderer=$1}',
            )
        }
        if (source !== body) replacements.set('/_next/static/chunks/' + file, body)
      }
      await p.route(
        (u) => u.origin === url && replacements.has(u.pathname),
        async (r) => {
          await r.fulfill({
            contentType: 'text/javascript',
            body: replacements.get(new URL(r.request().url()).pathname),
          })
        },
      )
    } else if (runSwitches) {
      await p.route(
        /\/_next\/static\/chunks\/(editor-integration_packages_viewer_dist_(lib|components|systems)_|editor-integration_apps_editor_components_|string-lights-plugin_src_).*\.js$/,
        async (r) => {
          if (r.request().method() !== 'GET' || new URL(r.request().url()).origin !== url)
            return r.fallback()
          const x = await r.fetch(),
            body = (await x.text())
              .replace(
                /const scene = (\S+\["useScene"\])\.getState\(\);/g,
                (_, n) => 'window.sc=' + n + ';' + _,
              )
              .replace(
                /enabled: (\S+\["useEnvironmentStore"\])\.getState\(\).environmentEnabled/g,
                (_, k) => 'enabled: (window.env=' + k + ').getState().environmentEnabled',
              )
              .replace(
                /const depthMode = \(0, (\S+\["default"\])\)\(\{\s+"PostProcessingPasses.useViewer\[depthMode\]"/,
                (_, name) =>
                  'window.viewer=' + name + ';window.world=scene;window.renderer=renderer;' + _,
              )
          await r.fulfill({ response: x, body })
        },
      )
    }
    if (profileFrames) await p.addInitScript(require('./profile-frames.cjs'))
    const c = await p.context().newCDPSession(p)
    if (process.env.PROFILE) {
      await c.send('Profiler.enable')
      await c.send('Profiler.setSamplingInterval', { interval: 2000 })
      await c.send('Profiler.start')
    }
    const start = Date.now()
    await p.goto(url + '/scene/' + id, {
      waitUntil: 'domcontentloaded',
      timeout: 135000,
    })
    console.log('DOM', Date.now() - start)
    await p
      .waitForFunction(() => __load.marks.visible != null, null, { timeout: 95000 })
      .catch(() => console.log('timeout'))
    if (process.env.PROFILE) {
      const { profile } = await c.send('Profiler.stop')
      fs.writeFileSync(out + '/cpu.json', JSON.stringify(profile))
    }
    console.log('seen', await p.evaluate(() => __load.marks))
    await p.screenshot({ path: out + '/ready.jpg', quality: 85 })
    if (runSwitches) {
      await p.waitForFunction(
        () =>
          window.viewer &&
          window.world &&
          window.sc &&
          window.env &&
          sc.getState().dirtyNodes.size === 0,
        null,
        { timeout: 20000 },
      )
      await p.evaluate(() => {
        __load.marks.settled = Math.round(performance.now())
      })
    }
    await p.waitForTimeout(3000)
    const report = await p.evaluate(() => {
      const a = performance.getEntriesByType('navigation')[0]
      const res = performance
        .getEntriesByType('resource')
        .map(
          ({ name, startTime, responseEnd, encodedBodySize, decodedBodySize, initiatorType }) => [
            new URL(name).pathname,
            Math.round(startTime),
            Math.round(responseEnd),
            encodedBodySize,
            decodedBodySize,
            initiatorType,
          ],
        )
      return {
        ...__load,
        net: res,
        nav: [
          a.responseStart,
          a.responseEnd,
          a.domContentLoadedEventEnd,
          a.loadEventEnd,
          a.encodedBodySize,
          a.decodedBodySize,
        ],
        measures: performance
          .getEntriesByType('measure')
          .filter((m) => m.duration > 50)
          .slice(-40)
          .map((m) => [m.name, m.startTime, m.duration]),
        canvas: document.querySelector('canvas')?.width,
      }
    })
    if (runSwitches) {
      console.log(
        'hooks',
        await p.evaluate(() => [
          typeof viewer,
          typeof sc,
          typeof env,
          typeof renderer,
          viewer.getState().textures,
          viewer.getState().shading,
          world.getObjectByName('Product light field')?.stats,
        ]),
      )
      if (process.env.CPUSW) {
        await c.send('Profiler.enable')
        await c.send('Profiler.setSamplingInterval', { interval: 2000 })
        await c.send('Profiler.start')
      }
      await p.evaluate(() => {
        const ids = () => {
          const result = []
          world.traverse((object) => {
            if (object.name === 'item-batch') result.push(object.id)
          })
          return result
        }
        const initial = new Set(ids())
        window.batchSample = () => {
          const current = ids()
          return {
            initial: initial.size,
            current: current.length,
            retained: current.filter((id) => initial.has(id)).length,
          }
        }
      })
      report.steps = []
      if (process.env.RENDER_MENU === '1') {
        report.renderMenu = []
        for (const mode of ['rendered', 'solid', 'rendered']) {
          await p.getByText('显示', { exact: true }).first().click({ timeout: 5000 })
          const trigger = p.getByRole('menuitem').filter({ hasText: '渲染' }).first()
          await trigger.hover({ timeout: 5000 })
          const option = p.locator('[role="menuitem"]:not([aria-haspopup])').filter({
            has: p.getByText(mode === 'rendered' ? '渲染' : '实体', { exact: true }),
          })
          await option.waitFor({ state: 'visible', timeout: 5000 })
          await option.evaluate((el) => {
            el.addEventListener('pointerdown', () => {
              const q = window.__load
              window.menuStart = {
                n: q.frames.length, t: performance.now(), sh: q.shaders, pipes: q.pipes, asyncPipes: q.asyncPipes,
              }
            }, { once: true })
          })
          await option.click({ timeout: 5000 })
          await p.waitForTimeout(800)
          const state = await p.evaluate(() => {
            const q = window.__load, a = window.menuStart
            const times = q.frames.slice(a.n).map((x) => x[1])
            const gaps = times.map((stamp, i) => Math.round(stamp - (i === 0 ? a.t : times[i - 1])))
            return {
              mode: viewer.getState().shading, first: gaps[0], max: Math.max(...gaps), n: gaps.length,
              sh: q.shaders - a.sh, pipes: q.pipes - a.pipes, asyncPipes: q.asyncPipes - a.asyncPipes,
              batches: window.batchSample(), lights: world.getObjectByName('Product light field')?.stats.count,
            }
          })
          assert.equal(state.mode, mode)
          assert(state.n > 0)
          console.log('render menu', JSON.stringify(state))
          report.renderMenu.push(state)
          await p.screenshot({ path: out + '/menu-' + mode + '-' + report.renderMenu.length + '.jpg', quality: 96 })
        }
      } else if (process.env.MENU) {
        report.menu = []
        await p.evaluate(() => {
          const c = world.__r3f.root.getState().controls
          c.setLookAt(-4, 7.5, 22, 1, 1.4, -2, false)
          env.setState({
            skyScrubbing: true,
            skySettings: { ...env.getState().skySettings, timeOfDay: 0, sunMode: 'time' },
          })
        })
        const choose = async (name, check) => {
          const option = p.getByText(name, { exact: true }).last()
          if (!(await option.isVisible())) {
            const menu = p.getByText('模型外观', { exact: true }).last()
            if (!(await menu.isVisible()))
              await p.getByText('显示', { exact: true }).first().click({ timeout: 4500 })
            await menu.hover({ timeout: 4500 })
          }
          await p.evaluate(() => {
            window.sampleStart = {
              n: __load.frames.length,
              sh: __load.shaders,
              pipes: __load.pipes,
              asyncPipes: __load.asyncPipes,
            }
          })
          await option.click({ timeout: 4500 })
          await p.waitForTimeout(850)
          const state = await p.evaluate(() => {
            const v = viewer.getState()
            return [
              v.textures,
              v.depthMode,
              v.keepLightsInClay,
              world.getObjectByName('Product light field')?.stats.count,
              Object.keys(v.itemLoadFailures),
            ]
          })
          const metrics = await p.evaluate(() => {
            const lamp = world.getObjectByName('Product light field')
            const ts = __load.frames.slice(window.sampleStart.n).map((x) => x[1])
            return {
              max: Math.max(...ts.slice(1).map((x, i) => x - ts[i])),
              shaders: __load.shaders - window.sampleStart.sh,
              pipes: __load.pipes - window.sampleStart.pipes,
              asyncPipes: __load.asyncPipes - window.sampleStart.asyncPipes,
              light: lamp?.id,
              gain: lamp?.gain.value ?? 0,
              cores: world.getObjectByName('Visible lamp cores')?.visible ?? false,
            }
          })
          report.menu.push({ name, state, metrics })
          console.log(name, JSON.stringify(state), JSON.stringify(metrics))
          if (check[1] || (!check[0] && !check[2])) {
            assert(!metrics.cores)
            assert(!metrics.gain)
            assert(!state[3])
          }
          assert.deepEqual(state.slice(0, 3), check)
          assert.equal(state.at(-1).length, 0)
          if (
            !check[1] &&
            check[2] &&
            original.graphHash ===
              '95688dcfd2000bffee21ff66e6038bf03fe23981b8ae970ca951979615a415c2'
          )
            assert.equal(state[3], 1535)
          await p.screenshot({
            path: out + '/ui-' + name + '-' + Number(check[2]) + '.jpg',
            quality: 90,
          })
        }
        await choose('无材质（素模）', [false, false, true])
        await choose('素模下保留灯光', [false, false, false])
        await choose('素模下保留灯光', [false, false, true])
        await choose('深度图', [false, true, true])
        await choose('显示材质', [true, false, true])
      } else
        for (let k of (
          process.env.STEPS ||
          'clay materials clay materials rendered solid rendered solid edges-off edges-soft shadow-off shadow-on hide show rain clear rain clear night noon'
        ).split(' ')) {
          const step = await p.evaluate(async (k) => {
            const q = __load,
              v = viewer.getState(),
              now = () => performance.now(),
              before = now(),
              a = q.frames.length,
              ns = q.shaders,
              np = q.pipes,
              na = q.asyncPipes
            if (k === 'clay' || k === 'materials' || k === 'depth') v.setModelAppearance(k)
            else if (k === 'solid' || k === 'rendered') v.setShading(k)
            else if (k.startsWith('edges-')) v.setEdges(k.slice(6))
            else if (k.startsWith('shadow-')) v.setShadows(k === 'shadow-on')
            else if (k === 'hide' || k === 'show') {
              const s = sc.getState()
              const o = Object.values(s.nodes).find(
                (x) => x.type === 'item' && x.visible !== false && !x.asset?.src?.includes('light'),
              )
              if (k === 'hide') window.hideId = o.id
              s.updateNode(hideId, { visible: k === 'show' })
            } else if (k === 'rain' || k === 'clear')
              env.setState({
                weatherSettings: {
                  ...env.getState().weatherSettings,
                  rain: k === 'rain' ? 0.55 : 0,
                },
              })
            else if (k === 'night' || k === 'noon')
              env.setState({
                skyScrubbing: true,
                skySettings: {
                  ...env.getState().skySettings,
                  timeOfDay: k === 'night' ? 0 : 12,
                  sunMode: 'time',
                },
              })
            const call = now() - before
            const ticks = []
            do {
              await new Promise((r) => requestAnimationFrame(r))
              ticks.push(now())
            } while (
              (q.frames.length < a + 15 || now() - before < 750 || now() - ticks.at(-4) > 210) &&
              now() - before < 10000
            )
            const samples = q.frames.slice(a)
            const d = samples.map(([, t], i) => Math.round(t - (samples[i - 1]?.[1] ?? before)))
            return {
              k,
              t: Math.round(before),
              call: Math.round(call),
              first: d[0],
              max: Math.max(...d),
              four: Math.round((samples[3]?.[1] ?? now()) - before),
              n: d.length,
              frames: d,
              sh: q.shaders - ns,
              pipes: q.pipes - np,
              asyncPipes: q.asyncPipes - na,
              tri: renderer.info.render.triangles,
              count: world.getObjectByName('Product light field')?.stats.count,
              dirty: sc?.getState().dirtyNodes.size,
              batches: window.batchSample(),
            }
          }, k)
          report.steps.push(step)
          const { frames, ...short } = step
          console.log('step', JSON.stringify(short))
          fs.writeFileSync(out + '/steps.json', JSON.stringify(report.steps))
          if (process.env.SNAPS) await p.screenshot({ path: out + '/' + k + '.jpg', quality: 90 })
        }
      if (process.env.ORBIT && !process.env.MENU && !process.env.RENDER_MENU) {
        report.orbit = await p.evaluate(
          async ({ n, profileFrames }) => {
            const controls = world.__r3f.root.getState().controls
            const v = viewer.getState()
            v.setModelAppearance('clay')
            v.setKeepLightsInClay(true)
            v.setShading('rendered')
            env.setState({
              skyScrubbing: true,
              skySettings: { ...env.getState().skySettings, timeOfDay: 0, sunMode: 'time' },
            })
            const frames = __load.frames
            const target = frames.length + 45
            const endProfile =
              profileFrames && window.startViewerProfile(renderer, () => frames.length > target)
            const start = performance.now()
            while (frames.length <= target + n) {
              const t = await new Promise((r) => requestAnimationFrame(r))
              const a = (t - start) * 0.0016
              controls.setLookAt(
                -4 + Math.sin(a) * 7,
                7.5,
                22 + Math.cos(a) * 1.8,
                1,
                1.4,
                -2,
                false,
              )
              if (t - start > 110000) throw Error('orbit timeout')
            }
            controls.setLookAt(-4, 7.5, 22, 1, 1.4, -2, false)
            const ts = frames.slice(-n - 1).map((x) => x[0])
            const delta = ts
              .slice(1)
              .map((x, i) => x - ts[i])
              .sort((a, b) => a - b)
            const field = world.getObjectByName('Product light field')
            return {
              n,
              profile: endProfile ? await endProfile() : undefined,
              hz: (1000 * n) / (ts.at(-1) - ts[0]),
              p95: delta[Math.floor(n * 0.95)],
              max: delta.at(-1),
              over25: delta.filter((x) => x > 25).length,
              count: field.stats.count,
              tri: renderer.info.render.triangles,
              pixels: [renderer.domElement.width, renderer.domElement.height],
              samples: renderer.samples,
              shading: viewer.getState().shading,
              clay: !viewer.getState().textures,
            }
          },
          { n: Number(process.env.ORBIT), profileFrames },
        )
        if (profileFrames) assert(report.orbit.profile['frame-cpu']?.n, '未采集到 CPU 帧计时')
        console.log('orbit', report.orbit)
        await p.waitForTimeout(700)
        await p.screenshot({ path: out + '/night-clay.jpg', quality: 93 })
        await p.evaluate(() => viewer.getState().setModelAppearance('materials'))
        await p.waitForTimeout(1100)
        await p.screenshot({ path: out + '/night-materials.jpg', quality: 93 })
      }
      report.after = await p.evaluate(() => ({
        slow: __load.slow,
        long: __load.long,
        failures: viewer.getState().itemLoadFailures,
      }))
      if (process.env.CPUSW) {
        const { profile } = await c.send('Profiler.stop')
        fs.writeFileSync(out + '/cpu.json', JSON.stringify(profile))
      }
    }

    report.runId = require('node:crypto').randomUUID()
    if (process.env.OAK_LOCAL_RELEASE) {
      report.buildId = fs
        .readFileSync('apps/editor/build/' + process.env.OAK_LOCAL_RELEASE + '/BUILD_ID', 'utf8')
        .trim()
    }
    report.version = original.version
    report.graphHash = original.graphHash
    report.build = process.env.OAK_LOCAL_RELEASE || 'dev'
    report.platform = process.platform
    report.browserHeap = await c.send('Runtime.getHeapUsage')
    report.glb = report.net
      .filter(([path]) => path.endsWith('.glb'))
      .reduce((a, r) => ({ count: a.count + 1, bytes: a.bytes + r[4] }), { count: 0, bytes: 0 })
    console.log('settled', report.marks.settled, 'models', report.glb)
    report.browser = b.version()
    report.writes = writes
    report.errors = bad
    fs.writeFileSync(out + '/load.json', JSON.stringify(report))
    console.log(
      'nav',
      report.nav,
      'long',
      report.long.sort((a, b) => b[1] - a[1]).slice(0, 9),
      'net',
      report.net.length,
      'shaders',
      report.shaders,
      'frames',
      report.frames.length,
      'bad',
      bad.slice(0, 3),
      'writes',
      writes.length,
    )
    const after = await (await fetch(url + '/api/scenes/' + id)).json()
    assert.equal(original.graphHash, after.graphHash)
    assert.equal(original.version, after.version)
    if (runSwitches) {
      assert.equal(Object.keys(report.after.failures).length, 0)
      assert(report.steps.every((step) => step.n > 0))
      if (
        original.graphHash === require('./performance-budget.cjs').referenceHome
      ) {
        assert(report.steps.every((step) => step.k === 'depth' || step.count === 1535))
        assert(
          report.steps
            .filter((step) => step.k === 'clay' || step.k === 'materials')
            .every((step) => step.batches.retained > 0),
        )
      }
    }
    assert(report.marks.visible && report.frames.length > 4)
    assert.deepEqual(bad, [])
    if (process.env.GATE) {
      const { checkPerformance } = require('./performance-budget.cjs')
      const issues = checkPerformance(report, process.env.GATE)
      assert.deepEqual(issues, [], '性能未通过 ' + issues.join(' / '))
    }
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
