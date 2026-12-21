import { expect, test, spyOn } from 'bun:test'
import {
  AmbientLight,
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Ray,
  Scene,
  Vector2,
  Vector3,
} from 'three'
import { BATCHED_LAYER, OVERLAY_LAYER } from './layers'
import { hideFromScene, showInScene } from './scene-visibility'
import { createSurfaceQuery, registerSurfaceSource } from './surface-query'
import {
  getViewFocusOpacity,
  getViewFocusTargets,
  isViewFocusBlocker,
  pickViewFocus,
  registerViewFocus,
  renderWithViewFocus,
} from './view-focus'

function fixture() {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  const source = new MeshBasicMaterial()
  const rail = new Mesh(new BoxGeometry(2, 0.04, 0.08), source)
  const second = new Mesh(rail.geometry, source)
  second.position.x = 2
  const group = new Group()
  group.add(rail, second)
  scene.add(group)
  const focus = new Vector3(0, 0, -0.045)
  const query = createSurfaceQuery()
  const cast = (ray: Ray, far: number) => query(ray, [{ id: 'any', object: group }], { far })
  const look = (z: number) => {
    camera.position.set(0, 0, z)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
  }
  look(2)
  const attach = () => registerViewFocus(scene, { camera, point: () => focus, cast })
  const draw = () => renderWithViewFocus(scene, camera, () => rail.material)
  return { scene, camera, rail, second, source, focus, cast, look, attach, draw, group }
}

test('the camera only fades the obstructing mesh in the active draw, never its neighbour or shared material', () => {
  const { scene, camera, rail, second, source, look, attach, draw } = fixture()
  const end = attach()
  const faded = draw()
  expect(faded.opacity).toBeCloseTo(0.26)
  expect(faded.transparent).toBe(true)
  expect(faded.depthWrite).toBe(false)
  expect(draw()).toBe(faded)
  expect(rail.material).toBe(source)
  expect(source.opacity).toBe(1)
  expect(source.transparent).toBe(false)
  expect(renderWithViewFocus(scene, camera, () => second.material)).toBe(source)
  expect(renderWithViewFocus(scene, camera.clone(), () => rail.material)).toBe(source)
  expect(() =>
    renderWithViewFocus(scene, camera, () => {
      throw Error('draw failed')
    }),
  ).toThrow('draw failed')
  expect(rail.material).toBe(source)
  look(-2)
  expect(draw()).toBe(source)
  look(2)
  expect(draw()).toBe(faded)
  let disposed = 0
  faded.addEventListener('dispose', () => disposed++)
  end()
  end()
  expect(disposed).toBe(1)
  expect(draw()).toBe(source)
  expect(camera.fov).toBe(50)
})

test('self-contact and aim outside the viewport do not fade the support, depth hysteresis prevents flashing', () => {
  const { focus, source, attach, draw } = fixture()
  const end = attach()
  for (const z of [0.045, 0.04, 0.039, 0.037]) {
    focus.z = z
    expect(draw()).toBe(source)
  }
  focus.z = 0.034
  const faded = draw()
  expect(faded).not.toBe(source)
  focus.z = 0.037
  expect(draw()).toBe(faded)
  focus.z = 0.039
  expect(draw()).toBe(source)
  for (const p of [new Vector3(0, 0, 3), new Vector3(10, 0, 0), new Vector3(0, 0, -101)]) {
    focus.copy(p)
    expect(draw()).toBe(source)
  }
  end()
})

test('one ray fades independent layers, preserving nearest selection, rear and adjacent geometry', () => {
  const { scene, camera, rail, second, group, source, focus, look } = fixture()
  const front = new Mesh(rail.geometry, source)
  front.position.z = 0.3
  const rear = new Mesh(rail.geometry, source)
  rear.position.z = -0.3
  group.add(front, rear)
  const query = createSurfaceQuery()
  let rays = 0
  const seen: unknown[] = []
  const end = registerViewFocus(scene, {
    camera,
    point: () => focus,
    cast: (ray, far, report) => {
      rays++
      const result = query(
        ray,
        [
          { id: 'front', object: front },
          { id: 'all', object: group },
        ],
        {
          far,
          onSurface(hit) {
            seen.push(hit.object)
            report(hit)
          },
        },
      )
      expect(result?.object).toBe(camera.position.z > 0 ? front : rear)
      return result
    },
  })
  const draw = (callback: () => void) => renderWithViewFocus(scene, camera, callback)
  draw(() => {
    expect(front.material.transparent).toBe(true)
    expect(rail.material.transparent).toBe(true)
    expect((1 - front.material.opacity) * (1 - rail.material.opacity)).toBeCloseTo(0.74)
    expect(second.material).toBe(source)
    expect(rear.material).toBe(source)
  })
  expect(rays).toEqual(1)
  expect(seen.length).toBe(2)
  expect(seen[0]).toBe(front)
  expect(seen[1]).toBe(rail)
  expect(() =>
    draw(() => {
      throw Error('draw failed')
    }),
  ).toThrow('draw failed')
  expect(rail.material).toBe(source)
  expect(front.material).toBe(source)
  look(-2)
  draw(() => {
    expect(front.material).toBe(source)
    expect(rail.material).toBe(source)
    expect(rear.material.opacity).toBeCloseTo(0.26)
    end()
  })
  expect(rear.material).toBe(source)
})

test('a grouped instance ahead of a real panel never fades the whole batch or masks the next layer', () => {
  const { scene, camera, rail, focus, source } = fixture()
  const batch = new InstancedMesh(rail.geometry, source, 2)
  batch.position.z = 0.4
  scene.add(batch)
  const query = createSurfaceQuery()
  const end = registerViewFocus(scene, {
    camera,
    point: () => focus,
    cast: (ray, far, onSurface) =>
      query(
        ray,
        [
          { id: 'batch', object: batch },
          { id: 'rail', object: rail },
        ],
        { far, onSurface },
      ),
  })
  renderWithViewFocus(scene, camera, () => {
    expect(batch.material).toBe(source)
    expect(rail.material.transparent).toBe(true)
  })
  expect(rail.material).toBe(source)
  end()
})

test('an orthographic camera uses the correct parallel ray and the last active edit wins', () => {
  const { scene, rail, focus, source, cast } = fixture()
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 20)
  camera.position.z = 2
  camera.updateMatrixWorld()
  const draw = () => renderWithViewFocus(scene, camera, () => rail.material)
  focus.x = 0.9
  const end = registerViewFocus(scene, { camera, cast, point: () => focus })
  expect(draw()).not.toBe(source)
  const release = registerViewFocus(scene, { camera, cast, point: () => undefined })
  expect(draw()).toBe(source)
  release()
  expect(draw()).not.toBe(source)
  end()
  expect(draw()).toBe(source)
})

test('hidden geometry, detached proxies and aggregated instances never change', () => {
  const { scene, camera, focus, rail, group, source, draw } = fixture()
  const instance = new InstancedMesh(rail.geometry, source, 2)
  scene.add(instance)
  const proxy = rail.clone()
  for (const object of [instance, proxy, rail]) {
    const end = registerViewFocus(scene, {
      camera,
      point: () => focus,
      cast: () => ({ object, distance: 1 }),
    })
    if (object === rail) group.visible = false
    expect(renderWithViewFocus(scene, camera, () => object.material)).toBe(source)
    if (object === rail) {
      group.visible = true
      for (const layer of [OVERLAY_LAYER, BATCHED_LAYER]) {
        rail.layers.set(layer)
        expect(draw()).toBe(source)
      }
    }
    end()
  }
})

test('multiple slots retain existing translucency and all preview materials are released on replacement', () => {
  const { scene, camera, focus, rail, source } = fixture()
  const slots = [source, new MeshBasicMaterial({ opacity: 0.1, transparent: true })]
  const mesh = new Mesh(rail.geometry, slots)
  scene.add(mesh)
  const end = registerViewFocus(scene, {
    camera,
    point: () => focus,
    cast: () => ({ object: mesh, distance: 1 }),
  })
  const draw = () => renderWithViewFocus(scene, camera, () => mesh.material)
  const faded = draw()
  expect(faded.map((m) => m.opacity)).toEqual([0.26, 0.1])
  expect(mesh.material).toBe(slots)
  let disposed = 0
  for (const m of faded) m.addEventListener('dispose', () => disposed++)
  mesh.material = slots.slice()
  expect(draw()).not.toBe(faded)
  expect(disposed).toBe(2)
  end()
})

test('choose a new point on the projected guide without joining disjoint runs or moving either', () => {
  const { camera } = fixture()
  const viewport = { width: 700, height: 500 },
    pointer = new Vector2(0, 0)
  const ray = new Ray(camera.position, new Vector3(0, 0, -1))
  const pick = (runs: [number, number, number][][]) =>
    pickViewFocus(camera, ray, pointer, viewport, runs)
  expect(
    pick([
      [
        [-2, 0, 0],
        [-1, 0, 0],
      ],
      [
        [1, 0, 0],
        [2, 0, 0],
      ],
    ]),
  ).toBeUndefined()
  expect(
    pick([
      [
        [-1, 0, 3],
        [1, 0, 3],
      ],
    ]),
  ).toBeUndefined()
  expect(
    pick([
      [
        [-1, 0, -1],
        [1, 0, -1],
      ],
      [
        [-1, 0, 0],
        [1, 0, 0],
      ],
    ])?.toArray(),
  ).toEqual([0, 0, 0])
  expect(
    pick([
      [
        [-1, 0.03, 0],
        [1, 0.03, 0],
      ],
    ])?.y,
  ).toBeCloseTo(0.03)
  expect(
    pick([
      [
        [-1, 0.1, 0],
        [1, 0.1, 0],
      ],
    ]),
  ).toBeUndefined()
})

test('selection focuses a registered instance without exposing its batch', () => {
  const { scene, camera, rail, second, cast } = fixture()
  const owner = new Group()
  scene.add(owner)
  const source = rail.clone()
  const release = registerSurfaceSource(owner, () => source)
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    passThrough: true,
    cast,
    selection: { ids: new Set(['selected']), roots: new Set([owner]) },
  })
  expect([...getViewFocusTargets(scene, camera)]).toEqual(['selected'])
  expect(owner.children).toHaveLength(1)
  expect(isViewFocusBlocker(second, camera, 'sibling')).toBe(true)
  end()
  expect(owner.children).toHaveLength(0)
  release()
})

test('leaf cutouts still pass their original alpha mask in the preview', () => {
  const { source, attach, draw } = fixture()
  source.alphaTest = 0.5
  const end = attach()
  expect(draw().alphaTest).toBeCloseTo(0.13)
  expect(source.alphaTest).toBe(0.5)
  end()
})

test('only the owners of actual blockers leave a batch, across moves, isolation and cleanup', () => {
  const { scene, camera, rail, second, source, focus, look } = fixture()
  const wall = rail.clone()
  wall.position.z = 0.3
  scene.add(wall)
  hideFromScene(rail, 'batched')
  hideFromScene(second, 'batched')
  hideFromScene(wall, 'wall-batched')
  const query = createSurfaceQuery()
  const end = registerViewFocus(scene, {
    camera,
    point: () => focus,
    cast: (ray, far, onSurface) =>
      query(
        ray,
        [
          { id: 'wall', object: wall },
          { id: 'rail', object: rail },
          { id: 'sibling', object: second },
        ],
        { far, onSurface },
      ),
  })
  let requests = 0
  const owners = () => [...getViewFocusTargets(scene, camera)].sort()
  const draw = () =>
    renderWithViewFocus(
      scene,
      camera,
      () => [wall.material, rail.material, second.material],
      () => requests++,
    )
  expect(draw()).toEqual([source, source, source])
  expect(owners()).toEqual(['rail', 'wall'])
  expect(getViewFocusTargets(scene, camera.clone()).size).toBe(0)
  expect(getViewFocusTargets(new Scene(), camera).size).toBe(0)
  expect(requests).toBe(1)
  hideFromScene(wall, 'isolated')
  draw()
  expect(owners()).toEqual(['rail'])
  showInScene(wall, 'isolated')
  showInScene(rail, 'batched')
  showInScene(wall, 'wall-batched')
  const [first, next, sibling] = draw()
  expect(first?.transparent).toBe(true)
  expect(next?.transparent).toBe(true)
  expect(sibling).toBe(source)
  expect(owners()).toEqual(['rail', 'wall'])
  draw()
  expect(requests).toBe(3)
  look(-2)
  expect(draw()).toEqual([source, source, source])
  expect(owners()).toEqual([])
  look(2)
  draw()
  end()
  expect(owners()).toEqual([])
  expect(source.transparent).toBe(false)
})
test('focus dims every non-target, including behind, off-axis and instanced objects, at any angle', () => {
  const { scene, camera, rail, second, cast, source, look } = fixture()
  const batch = new InstancedMesh(rail.geometry, source, 2)
  const preview = rail.clone()
  const effects = Object.assign(new MeshBasicMaterial({ transparent: true, depthWrite: false }), {
    vertexNode: {},
  })
  const billboard = new Mesh(rail.geometry, effects)
  scene.add(billboard)
  const back = rail.clone()
  back.position.z = -4
  scene.add(batch, preview, back)
  const stop = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    selection: { ids: new Set(['subject']), roots: new Set([rail, preview]) },
    cast,
    passThrough: true,
  })
  for (const z of [2, -2]) {
    look(z)
    renderWithViewFocus(scene, camera, () => {
      expect(rail.material).toBe(source)
      expect(preview.material).toBe(source)
      expect(second.material.opacity).toBeLessThan(0.2)
      expect(back.material.transparent).toBe(true)
      expect(batch.material.transparent).toBe(true)
      expect(billboard.material.visible).toBe(false)
    })
    expect(billboard.material).toBe(effects)
    expect(effects.visible).toBe(true)
    expect(second.material).toBe(source)
    expect(isViewFocusBlocker(rail, camera)).toBe(false)
    expect(isViewFocusBlocker(second, camera)).toBe(true)
  }
  stop()
  expect(isViewFocusBlocker(second, camera)).toBe(false)
})

test('isolated focus keeps nested targets, light rigs and previews, restoring every mask even on failure', () => {
  const { scene, camera, rail, second, cast, source } = fixture()
  const parent = new Mesh(rail.geometry, source)
  parent.add(rail)
  const preview = rail.clone()
  const ambient = new AmbientLight(0x0a1320, 0.1)
  const batch = new InstancedMesh(rail.geometry, source, 2)
  second.layers.enable(OVERLAY_LAYER)
  const mask = second.layers.mask
  scene.add(parent, preview, ambient, batch)
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    cast,
    passThrough: true,
    selection: {
      ids: new Set(['rail']),
      roots: new Set([rail, preview]),
      isolate: { ambientFloor: 1.5 },
    },
  })
  expect(renderWithViewFocus(scene, camera.clone(), () => second.layers.mask)).toBe(mask)
  expect(() =>
    renderWithViewFocus(scene, camera, () => {
      expect(rail.layers.mask).toBe(1)
      expect(preview.layers.mask).toBe(1)
      expect(parent.visible).toBe(true)
      expect(parent.layers.mask).toBe(0)
      expect(second.layers.mask).toBe(0)
      expect(second.material).toBe(source)
      expect(batch.layers.mask).toBe(0)
      expect(ambient.intensity).toBe(1.5)
      expect(ambient.color.getHex()).toBe(0xffffff)
      throw Error('draw failed')
    }),
  ).toThrow('draw failed')
  expect(ambient.intensity).toBe(0.1)
  expect(ambient.color.getHex()).toBe(0x0a1320)
  expect(second.layers.mask).toBe(mask)
  expect(parent.layers.mask).toBe(1)
  expect(batch.layers.mask).toBe(1)
  expect(isViewFocusBlocker(second, camera)).toBe(true)
  end()
  expect(renderWithViewFocus(scene, camera, () => second.layers.mask)).toBe(mask)
})

test('context hides partial foreground obstructions and their lights, then restores them when orbiting', () => {
  const { scene, camera, rail, second, cast, look } = fixture()
  const front = new Mesh(new BoxGeometry(0.6, 0.4, 0.2))
  front.position.set(0.4, -0.18, 0.8)
  const back = front.clone()
  back.position.z = -0.8
  const bulbs = front.clone()
  const side = front.clone()
  side.position.x = 2
  const ground = new Mesh(new BoxGeometry(72, 8, 72))
  ground.position.set(0, -3.9, 4)
  scene.add(front, back, bulbs, side, ground)
  const surroundings = [
    { id: 'ground', object: ground },
    { id: 'target', object: rail },
    { id: 'front', object: front, attachments: [bulbs] },
    { id: 'behind', object: back },
    { id: 'side', object: side },
    { id: 'neighbour', object: second },
  ]
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    cast,
    selection: { roots: new Set([rail]), ids: new Set(['target']), surroundings },
  })
  let ms = 100
  const clock = spyOn(performance, 'now').mockImplementation(() => ms)
  const step = () => {
    ms += 40
    return renderWithViewFocus(scene, camera, () => {
      expect(ground.visible && ground.material.opacity === 1).toBe(true)
      expect([rail, second, side].every((o) => o.visible && o.material.opacity === 1)).toBe(true)
      const value = front.visible ? front.material.opacity : 0
      expect(bulbs.visible ? bulbs.material.opacity : 0).toBe(value)
      expect(getViewFocusOpacity(scene, camera, bulbs)).toBe(value)
      return value
    })
  }
  try {
    expect([...getViewFocusTargets(scene, camera)]).toEqual(['target', 'front'])
    const start = step()
    expect(start).toBeLessThan(1)
    const partial = step()
    expect(partial).toBeLessThan(start)
    expect(partial).toBeGreaterThan(0)
    expect(front.material).toBe(side.material)
    look(-2)
    expect(step()).toBeCloseTo(start)
    look(2)
    for (let i = 0; i < 8; i++) step()
    expect(() =>
      renderWithViewFocus(scene, camera, () => {
        expect(front.visible || bulbs.visible).toBe(false)
        throw Error('interrupted')
      }),
    ).toThrow('interrupted')
    expect(front.visible && bulbs.visible).toBe(true)
    look(-2)
    expect(step()).toBeGreaterThan(0)
    for (let i = 0; i < 8; i++) step()
    expect([...getViewFocusTargets(scene, camera)]).toEqual(['target', 'behind'])
    expect(renderWithViewFocus(scene, camera, () => back.visible)).toBe(false)
  } finally {
    clock.mockRestore()
    end()
  }
  expect(back.visible).toBe(true)
  expect(getViewFocusTargets(scene, camera).size).toBe(0)
})

test('an elevated camera sees through the gap in a row of low fixtures', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 2, 10)
  camera.lookAt(0, 1, 0)
  const tree = new Mesh(new BoxGeometry(1, 2, 1))
  tree.position.y = 1
  const lamps = new Group()
  const left = new Mesh(new BoxGeometry(0.2, 0.8, 0.2))
  left.position.set(-1, 0.4, 2)
  const right = left.clone()
  right.position.x = 1
  lamps.add(left, right)
  scene.add(tree, lamps)
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    cast: () => null,
    selection: {
      roots: new Set([tree]),
      ids: new Set(['tree']),
      surroundings: [
        { id: 'tree', object: tree },
        { id: 'lamps', object: lamps },
      ],
    },
  })
  expect([...getViewFocusTargets(scene, camera)]).toEqual(['tree'])
  camera.position.set(5, 1, 10)
  camera.lookAt(0, 1, 0)
  expect(getViewFocusTargets(scene, camera).has('lamps')).toBe(true)
  end()
})

test('orbiting past a batched obstacle twice reuses its fade mesh and releases it on exit', () => {
  const { scene, camera, rail, cast, look } = fixture()
  const owner = new Group()
  owner.position.z = 0.8
  scene.add(owner)
  const source = rail.clone()
  const release = registerSurfaceSource(owner, () => source)
  const end = registerViewFocus(scene, {
    camera,
    point: () => undefined,
    cast,
    selection: {
      roots: new Set([rail]),
      ids: new Set(['rail']),
      surroundings: [
        { id: 'rail', object: rail },
        { id: 'owner', object: owner },
      ],
    },
  })
  let ms = 100
  const clock = spyOn(performance, 'now').mockImplementation(() => ms)
  const draw = () => {
    ms += 40
    return renderWithViewFocus(scene, camera, () => (owner.children[0] as Mesh)?.material)
  }
  try {
    const material = draw()
    const mesh = owner.children[0]
    expect(mesh).toBeDefined()
    expect(material).not.toBe(rail.material)
    look(-2)
    for (let i = 0; i < 8; i++) draw()
    expect(owner.children.length).toBe(0)
    look(2)
    expect(draw()).toBe(material)
    expect(owner.children[0]).toBe(mesh)
  } finally {
    clock.mockRestore()
    end()
    release()
  }
  expect(owner.children.length).toBe(0)
})
