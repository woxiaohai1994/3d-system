import { type AnyNodeId, useScene } from '@pascal-app/core'
import {
  generateSceneMaterialId,
  type SceneMaterial,
  type SceneMaterialId,
} from '@pascal-app/core/schema'
import data from '../model-assets/oak-finishes.json'
import { looks, oakSources } from '../model-assets/oak-library'

type Finish = { color: string; r: number; m: number; a: number; t?: string; unlit?: boolean }
const finishes: Record<string, Finish> = data.materials
export const palette: Record<string, string[]> = data.palette
type Materials = Record<SceneMaterialId, SceneMaterial>

// Share finishes within one placed set, never overwrite a user's edited scene material.
export function sceneFinishes(materials: Materials) {
  const refs = new Map<string, string>()
  function add(key: string, name: string, f: Finish) {
    const existing = refs.get(key)
    if (existing) return existing
    const id = generateSceneMaterialId()
    materials[id] = {
      id,
      name,
      material: {
        preset: 'custom',
        ...(f.unlit ? { unlit: true } : {}),
        properties: {
          color: `#${f.color}`,
          roughness: f.r,
          metalness: f.m,
          side: 'double',
          opacity: f.a,
          transparent: f.a < 1,
        },
        ...(f.t
          ? {
              texture: {
                url: `/backlot/oak/finishes/${f.t}.png`,
                repeat: [1, 1] as [number, number],
              },
            }
          : {}),
      },
    }
    const ref = `scene:${id}`
    refs.set(key, ref)
    return ref
  }
  return {
    color(name: string, hex: string) {
      return add(hex, name, { color: hex, r: 0.8, m: 0, a: 1 })
    },
    slots(key: string) {
      const look = looks[key]
      if (!look || look.key === key) return undefined
      const slots: Record<string, string> = {}
      for (const [role, id] of Object.entries(look.slots)) {
        if (looks[look.key]!.slots[role] === id) continue
        slots[role] = add(id, `${oakSources.get(key)!.metadata.name} · ${role}`, finishes[id]!)
      }
      return Object.keys(slots).length ? slots : undefined
    },
  }
}

const choices = new Map<string, string[]>()
for (const [key, look] of Object.entries(looks)) {
  const keys = choices.get(look.key) ?? []
  if (!keys.some((k) => JSON.stringify(looks[k]!.slots) === JSON.stringify(look.slots)))
    keys.push(key)
  choices.set(look.key, keys)
}
export function finishChoices(src: string) {
  const key = src.match(/^\/backlot\/oak\/shared\/([^/]+)\.glb$/)?.[1]
  return key ? (choices.get(key) ?? []) : []
}

export function changeFinish(id: AnyNodeId, key: string) {
  const scene = useScene.getState()
  const node = scene.nodes[id]
  if (scene.readOnly || node?.type !== 'item' || !finishChoices(node.asset.src).includes(key))
    return
  const materials: Materials = {}
  const slots = sceneFinishes(materials).slots(key)
  // Switching back and forth should not fill the material picker with duplicates.
  for (const [role, ref] of Object.entries(slots ?? {})) {
    const materialId = ref.slice(6) as SceneMaterialId
    const candidate = materials[materialId]!
    const match = Object.values(scene.materials).find(
      (m) =>
        m.name === candidate.name &&
        JSON.stringify(m.material) === JSON.stringify(candidate.material),
    )
    if (!match) continue
    slots![role] = `scene:${match.id}`
    delete materials[materialId]
  }
  if (JSON.stringify(slots) === JSON.stringify(node.slots)) return
  useScene.setState({
    materials: { ...scene.materials, ...materials },
    nodes: { ...scene.nodes, [id]: { ...node, slots } },
  })
  scene.markDirty(id)
}
