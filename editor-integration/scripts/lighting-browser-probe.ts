// Run with node --experimental-strip-types scripts/lighting-browser-probe.ts. No editor or user data needed.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { build } from 'vite'
import { strict as assert } from 'node:assert'

const fixture = `import * as T from 'three/webgpu'
import {createSkyProvider} from './node_modules/@pascal-app/plugin-environment/src/atmosphere/sky-provider'
import {DEFAULT_SKY_SETTINGS} from './node_modules/@pascal-app/plugin-environment/src/atmosphere/settings'
import {SurfaceLight,SurfaceLightNode} from './packages/viewer/src/systems/item-light/surface-light'
async function main(){
const renderer=new T.WebGPURenderer({antialias:false,forceWebGL:location.search.includes('gl')})
renderer.setSize(65,65); renderer.setClearColor(0x000000)
document.body.append(renderer.domElement)
await renderer.init()
renderer.library.addLight(SurfaceLightNode,SurfaceLight)
const scene = new T.Scene, cam = new T.PerspectiveCamera(50,1,.01,40)
cam.position.set(0,0,3)
let l = new SurfaceLight()
scene.add(l)
const wall=new T.Mesh(new T.PlaneGeometry(12,12),new T.MeshStandardNodeMaterial({color:0xffffff,metalness:0,roughness:1}))
scene.add(wall)
window.run = async (d=0.3,n=1,col=[0.08,0.04,0.02],x=0,fov=50,range=5,y=0,angle=0)=>{
cam.fov=fov;cam.updateProjectionMatrix()
let data = new Float32Array(12*n)
for(let i=0;i<n;i++)data.set([x,y,d,range,col[0]/n,col[1]/n,col[2]/n,0.0001,0,-1,0,angle?Math.cos(angle*Math.PI/360):-1],i*12)
const next=l.sync(data,true);if(next!==l){scene.remove(l);l=next;scene.add(l)}renderer.initTexture(l.index.node.value);renderer.initTexture(l.sources.node.value)
return sample(scene)
}
// No object, camera or material edits between samples. Such edits would force
// uniform uploads and mask a stale environment on still receivers.
window.runSky = async () => {
  const empty = new T.Scene()
  const settings = {...DEFAULT_SKY_SETTINGS, northOffset:272, timeOfDay:18.65}
  const sky = createSkyProvider(settings)
  empty.environmentNode = sky.environmentNode
  empty.add(new T.Mesh(wall.geometry, new T.MeshStandardMaterial({color:0xffffff, roughness:1})))
  const pixels = []
  for (const timeOfDay of [18.65, 0, 12, 18.65]) {
    sky.update({...settings,timeOfDay}, 0)
    pixels.push(await sample(empty))
  }
  return pixels
}
async function sample(scene) {
for(let i=0;i<4;i++){renderer.render(scene,cam);await new Promise(requestAnimationFrame)}
const canvas=document.createElement('canvas');canvas.width=canvas.height=65
const ctx=canvas.getContext('2d')
renderer.render(scene,cam)
ctx.drawImage(renderer.domElement,0,0)
return [...ctx.getImageData(32,32,1,1).data]
}
window.backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL';window.ready=true
}
main()`
const input = resolve('lighting-probe-entry.ts')
const bundle = await build({
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  plugins: [
    {
      name: 'probe',
      resolveId(id) {
        return id === input ? input : null
      },
      load(id) {
        return id === input ? fixture : null
      },
    },
  ],
  build: { write: false, minify: false, rollupOptions: { input, output: { format: 'es' } } },
})
if (!('output' in bundle)) throw new Error('Missing fixture bundle')
const code = bundle.output[0].code
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH,
  args: [
    '--enable-unsafe-webgpu',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(process.platform === 'win32' ? ['--use-angle=d3d11', '--force-high-performance-gpu'] : []),
  ],
})
try {
  for (const mode of ['gpu', 'gl']) {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /GPUValidationError|THREE.TSL/.test(m.text()))
        errors.push(m.text())
    })
    await page.route('**/*', (r) =>
      r.request().url().includes('fixture.js')
        ? r.fulfill({ body: code, contentType: 'text/javascript' })
        : r.fulfill({
            body: '<script type="module" src="/fixture.js"></script>',
            contentType: 'text/html',
          }),
    )
    await page.goto('http://localhost/test?' + mode)
    await page.waitForFunction(() => Reflect.get(window, 'ready'))
    const result = await page.evaluate(async () => {
      const run = Reflect.get(window, 'run') as (
        ...args: unknown[]
      ) => Promise<[number, number, number, number]>
      const runSky = Reflect.get(window, 'runSky') as () => Promise<
        [number[], number[], number[], number[]]
      >
      const offscreen = [0.6, 1, [0.8, 0.1, 0.04], 1.25]
      return {
        backend: Reflect.get(window, 'backend'),
        near: await run(0.3),
        mid: await run(0.6),
        far: await run(1.2),
        off: await run(0.3, 1, [0, 0, 0]),
        dense: await run(0.3, 5000),
        blue: await run(0.3, 1, [0, 0, 0.08]),
        wide: await run(...offscreen, 80),
        cropped: await run(...offscreen, 40),
        beyond: await run(...offscreen, 40, 1),
        unbounded: await run(...offscreen, 40, 0),
        back: await run(-0.4),
        wash: await run(0.3, 1, [1, 0.5, 0.2], 0, 50, 3.6, 1, 52),
        narrow: await run(0.3, 1, [1, 0.5, 0.2], 0, 50, 3.6, 1, 24),
        short: await run(0.3, 1, [1, 0.5, 0.2], 0, 50, 0.8, 1, 52),
        above: await run(0.3, 1, [1, 0.5, 0.2], 0, 50, 3.6, -1, 52),
        sky: await runSky(),
      }
    })
    console.log(JSON.stringify(result))
    assert.equal(errors.length, 0, errors[0])
    assert.ok(result.near[0] > result.mid[0] && result.mid[0] > result.far[0] && result.far[0] > 0)
    assert.equal(result.off[0] + result.off[1] + result.off[2], 0)
    assert.ok(result.blue[2] > 100 && result.blue[0] === 0)
    assert.ok(Math.abs(result.dense[0] - result.near[0]) <= 1)
    assert.ok(result.wide[0] > 10 && Math.abs(result.wide[0] - result.cropped[0]) <= 2)
    assert.ok(
      result.beyond[0] === 0 && result.unbounded[0] >= result.cropped[0] && result.back[0] === 0,
    )
    assert.ok(
      result.wash[0] > 20 &&
        result.narrow[0] === 0 &&
        result.short[0] === 0 &&
        result.above[0] === 0,
    )
    const [dusk, night, noon, again] = result.sky
    assert.ok(dusk[0]! > dusk[2]! && night[2]! > night[0]! && noon[1]! > night[1]!)
    assert.ok(again.every((value, i) => Math.abs(value - dusk[i]!) <= 1))
    await page.close()
  }
} finally {
  await browser.close()
}
