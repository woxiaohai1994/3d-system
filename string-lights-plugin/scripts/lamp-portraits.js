import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  PMREMGenerator,
  Color,
  DirectionalLight,
  AmbientLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  Box3,
  DoubleSide,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { productParts } from '../src/lamps/library'
import { clips } from '../src/lamps/clip'
import { cableMesh } from '../src/lamps/cable'
import { cableSpec } from '../src/appearance'
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
const scene = new Scene(),
  cam = new PerspectiveCamera(24, 1, 0.001, 10)
const env = new PMREMGenerator(renderer)
scene.environment = env.fromScene(new RoomEnvironment(), 0.025).texture
scene.environmentIntensity = 0.66
scene.background = new Color('#19191e')
const key = new DirectionalLight(0xfff7ed, 1.7),
  rim = new DirectionalLight(0xdcf4ff, 2.3)
key.position.set(-2, 1, 2)
rim.position.set(2, 0, -1)
scene.add(key, rim, new AmbientLight(0xe6ecff, 0.46))
let obj = new Group()
window.draw = (name, size, lit = false) => {
  scene.remove(obj)
  obj = new Group()
  const [head, lens] = name.split('-')
  const data = {
    bulbHead: head,
    lens,
    fixture: name.includes('pin') ? 'stake' : 'strand',
    ...cableSpec(head),
  }
  for (const { geometry, material, emission } of productParts(data, 2)) {
    const m = new MeshStandardMaterial({
      color: material.color,
      roughness: material.roughness,
      metalness: material.metalness,
      transparent: material.transparent,
      opacity: material.opacity,
      depthWrite: material.depthWrite,
      side: DoubleSide,
    })
    if (geometry.name === 'facet' || geometry.name === 'prism') {
      m.color.set(lit ? '#b68131' : '#036a54')
      m.metalness = 0.58
      m.roughness = 0.125
    }
    if (emission && lit) {
      m.emissive.set('#ffbd5d')
      m.emissiveIntensity =
        geometry.name === 'glass'
          ? 0.075
          : geometry.name === 'facet' || geometry.name === 'prism'
            ? 0.19
            : geometry.name === 'frost'
              ? 0.37
              : 1.62
    }
    obj.add(new Mesh(geometry, m))
  }
  const mounted = name.endsWith('clip')
  if (mounted) {
    const lower = new Vector3(0, -0.025, 0),
      upper = new Vector3(0, -0.053, 0)
    const parts = [lower, upper].map((b) => ({
      a: b.clone().add(new Vector3(0, 0, -0.092)),
      b,
      metal: true,
      radius: 0.005,
    }))
    parts.push({ a: lower, b: new Vector3(), radius: 0.005, metal: false })
    for (const mesh of clips(
      { bulbs: [{ clip: { away: [0, 0, 1], support: 'edge', parts } }] },
      data.cableColor,
    )) {
      mesh.material = new MeshStandardMaterial({
        color: mesh.material.color,
        metalness: mesh.material.metalness,
        roughness: mesh.material.roughness,
      })
      obj.add(mesh)
    }
  }
  const center = new Box3().setFromObject(obj).getCenter(new Vector3())
  const max = mounted
    ? 0.172
    : head === 's14'
      ? 0.155
      : head === 'c9'
        ? data.fixture === 'stake'
          ? 0.385
          : 0.097
        : head === 'mini'
          ? 0.039
          : 0.057
  if (data.fixture === 'stake') {
    const leads = [-1, 1].map((d) =>
      Array.from({ length: 27 }, (_, i) => {
        const t = i / 26
        return [
          d * (0.006 + 0.14 * t * t),
          -0.004 - 0.11 * t - 0.035 * Math.sin(t * 3.8),
          0.006 * t,
        ]
      }),
    )
    for (const lead of leads)
      obj.add(
        new Mesh(
          cableMesh({ ...data, wire: 'outdoor', cableRadius: 0.00138 }, [lead], true),
          new MeshStandardMaterial({ color: data.cableColor }),
        ),
      )
  } else if (head !== 's14') {
    const points = [
      [-max, 0, 0.005],
      [-0.007, 0.0005, 0.002],
      [0, 0, 0],
      [0.007, 0.0005, -0.002],
      [max, -0.002, -0.012],
    ]
    const g = cableMesh(data, [points], true)
    obj.add(new Mesh(g, new MeshStandardMaterial({ color: data.cableColor, roughness: 0.34 })))
  } else if (head === 's14') {
    obj.add(
      new Mesh(
        cableMesh(
          data,
          [
            [
              [-max, 0, 0],
              [max, 0, 0],
            ],
          ],
          true,
        ),
        new MeshStandardMaterial({ color: data.cableColor }),
      ),
    )
  }
  obj.rotation.set(
    0.12,
    head === 's14' ? 0.64 : -0.39,
    head === 's14' ? Math.PI : data.fixture === 'stake' ? -0.09 : Math.PI + 0.49,
    'ZXY',
  )
  if (mounted) obj.rotation.set(0.22, 0.68, Math.PI + 0.12, 'ZXY')
  scene.add(obj)
  obj.position.copy(center.applyQuaternion(obj.quaternion)).negate()
  renderer.setSize(size, size)
  cam.position.set(0, 0, max * 2.36)
  renderer.render(scene, cam)
  return renderer.domElement.toDataURL('image/webp', 0.96)
}
