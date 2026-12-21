import { type ItemNode, sceneRegistry } from '@pascal-app/core'
import {
  Box3,
  Color,
  Group,
  InstancedBufferAttribute,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type PointLight,
  type Scene,
  type SpotLight,
  Vector3,
} from 'three'
import { registerEmitters } from './emitters'
import { candelaScale, itemLightRegistration, registerItemLight } from './item-light'

// A single GLB primitive may contain all the diffusers in a row of fixtures.
function diffuserCenters(mesh: Mesh, group?: number) {
  const { index, groups, attributes } = mesh.geometry
  const positions = attributes.position!
  const boxes: Box3[] = []
  const p = new Vector3()
  const ranges =
    group === undefined
      ? [{ start: 0, count: index?.count ?? positions.count }]
      : groups.filter((g) => g.materialIndex === group)
  for (const { start, count } of ranges)
    for (let i = start; i < start + count; i++) {
      p.fromBufferAttribute(positions, index ? index.getX(i) : i)
      const box = boxes.find((b) => b.distanceToPoint(p) < 0.28)
      if (box) box.expandByPoint(p)
      else boxes.push(new Box3(p.clone(), p.clone()))
    }
  return new InstancedBufferAttribute(
    new Float32Array(boxes.flatMap((box) => box.getCenter(p).toArray())),
    3,
  )
}

const lampSurfaces = new WeakSet<Mesh>()

export function isModelLightSurface(mesh: Mesh) {
  return lampSurfaces.has(mesh)
}

type Asset = Pick<ItemNode['asset'], 'name' | 'category' | 'interactive' | 'dimensions'>
export function bindModelLights(
  scene: Scene,
  root: Object3D,
  id: ItemNode['id'],
  asset: Asset,
  { enabled, textures }: { enabled: boolean; textures: boolean },
) {
  const release: (() => void)[] = []
  const native: (PointLight | SpotLight)[] = []
  const lamps: { mesh: Mesh; material: MeshStandardMaterial; group?: number }[] = []
  const fixture =
    /灯具|灯$|灯饰|(?:^|[-_ ])(?:lights?|lighting|lamps?|sconces?|pendants?|lanterns?|bollards?|chandeliers?)\b|gardenlights/i.test(
      asset.category + ' ' + asset.name,
    )
  root.traverse((child) => {
    const light = child as SpotLight
    if (light.isLight) {
      // Keep the clone as a transform anchor, never submit a second Three light.
      const mask = child.layers.mask
      child.layers.disableAll()
      release.push(() => {
        child.layers.mask = mask
      })
      if (light.isSpotLight || (child as PointLight).isPointLight) native.push(light)
      return
    }
    const mesh = child as Mesh
    if (!mesh.isMesh || !mesh.geometry.attributes.position || mesh.name === 'cutout') return
    const original = mesh.userData.pascalItemMaterialCapture?.authoredMaterials ?? mesh.material
    const materials: Material[] = Array.isArray(original) ? original : [original]
    materials.forEach((m, i) => {
      const material = m as MeshStandardMaterial
      const c = material.color
      if (
        /(?:bulb|filament|灯泡|灯珠)/i.test(m.name) ||
        (fixture &&
          (material.emissive?.getHex() > 0 ||
            (m as MeshBasicMaterial).isMeshBasicMaterial ||
            /diffuser/i.test(m.name) ||
            (c?.r > 0.85 && c.g > 0.5 && c.b < 0.55)))
      )
        lamps.push({ mesh, material, ...(Array.isArray(original) ? { group: i } : {}) })
    })
  })
  // A static batch hides the original mesh from the light field. Keep the
  // anchor available even while lights are off, so re-enabling needs no rebatch.
  for (const { mesh } of lamps) {
    lampSurfaces.add(mesh)
    release.push(() => lampSurfaces.delete(mesh))
  }
  const interactive = asset.interactive
  const effects = interactive?.effects.filter((e) => e.kind === 'light')
  if (enabled) {
    // Materials can be shared by every copy of the asset. Animate only
    // instance-local emission, including when an authored switch goes off.
    const surfaces = lamps.flatMap(({ mesh, material, group }) => {
      const current = mesh.material
      const m = (Array.isArray(current) ? current[group ?? 0] : current) as MeshStandardMaterial
      // Clay replaces the base colour, but the bulb still uses its authored emission.
      const source = textures ? m : material
      if (!source?.emissive?.getHex()) return []
      // A painted slot may use an unlit material. For clay the authored bulb
      // is then the only source with an emissive channel to animate.
      const lit = (m.emissive ? m : source).clone()
      lit.emissive.copy(source.emissive)
      lit.emissiveMap = source.emissiveMap
      lit.emissiveIntensity = source.emissiveIntensity
      mesh.material = Array.isArray(current) ? current.map((a, i) => (i === group ? lit : a)) : lit
      const assigned = mesh.material
      release.push(() => {
        if (mesh.material === assigned) mesh.material = current
        lit.dispose()
      })
      return [
        (value: number) => {
          lit.emissiveIntensity = value * source.emissiveIntensity
        },
      ]
    })
    const emit = (level: number) => {
      for (const set of surfaces) set(level)
    }
    if (interactive && effects?.length) {
      const host = sceneRegistry.nodes.get(id) ?? root.parent?.parent ?? root
      for (const [i, effect] of effects.entries())
        release.push(
          registerItemLight(
            scene,
            host,
            itemLightRegistration(id, effect, interactive),
            i === 0 ? emit : undefined,
          ),
        )
    } else if (native.length) {
      for (const light of native) {
        const spot = light as SpotLight
        const anchor = new Group()
        light.add(anchor)
        release.push(() => anchor.removeFromParent())
        const power = light.color.clone().multiplyScalar(light.intensity)
        release.push(
          registerEmitters(scene, {
            mesh: anchor,
            centers: new InstancedBufferAttribute(Float32Array.of(0, 0, 0), 3),
            power: new InstancedBufferAttribute(Float32Array.from(power.toArray()), 3),
            intensity: candelaScale,
            radius: 0.05,
            reach: light.distance,
            ...(spot.isSpotLight
              ? { beam: { cosine: Math.cos(spot.angle), direction: new Vector3(0, 0, -1) } }
              : {}),
          }),
        )
      }
    } else if (fixture || lamps.length) {
      const anchors: {
        mesh: Object3D
        material?: MeshStandardMaterial
        centers: InstancedBufferAttribute
      }[] = lamps
        .map(({ mesh, material, group }) => ({
          mesh,
          material,
          centers: diffuserCenters(mesh, group),
        }))
        .filter((a) => a.centers.count)
      if (!anchors.length) {
        const center = new Box3().setFromObject(root).getCenter(new Vector3())
        root.worldToLocal(center)
        anchors.push({
          mesh: root,
          centers: new InstancedBufferAttribute(Float32Array.from(center.toArray()), 3),
        })
      }
      for (const { mesh, material, centers } of anchors) {
        const power = new InstancedBufferAttribute(new Float32Array(centers.count * 3), 3)
        const tint = material?.emissive?.getHex()
          ? material.emissive.clone()
          : new Color(1, 0.49, 0.16)
        const strength = Math.max(tint.r, tint.g, tint.b)
        tint.multiplyScalar(1 / strength)
        const reach = Math.min(3.6, Math.max(1.85, asset.dimensions[1] * 1.6 + 1.65))
        const intensity =
          candelaScale * Math.min(3, Math.max(0.5, strength * (material?.emissiveIntensity ?? 1)))
        let previous = -1
        release.push(
          registerEmitters(scene, {
            mesh,
            centers,
            power,
            reach,
            intensity,
            radius: 0.065,
            update(amount) {
              if (previous === amount) return
              previous = amount
              if (mesh === anchors[0]!.mesh) emit(amount)
              for (let i = 0; i < power.count; i++)
                power.setXYZ(i, tint.r * amount, tint.g * amount, tint.b * amount)
              power.needsUpdate = true
            },
          }),
        )
      }
    }
  }
  return () => {
    for (let i = release.length - 1; i >= 0; i--) release[i]!()
  }
}
