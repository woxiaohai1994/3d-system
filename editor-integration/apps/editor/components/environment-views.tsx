'use client'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { SELECT_CLASS, BUTTON_CLASS } from '@environment/atmosphere/controls'
import { useEnvironmentStore } from '@environment/store'
import {
  type AnyNode,
  type AnyNodeId,
  type CameraPose,
  emitter,
  type SiteNode,
  useScene,
} from '@pascal-app/core'
import { subscribeCameraPose } from '@pascal-app/editor'
import {
  EnvironmentConfigurationSchema,
  exportEnvironmentConfiguration,
} from '@pascal-app/plugin-environment'
import { normalizeEnvironmentBrightness, normalizeSceneLook } from '@pascal-app/viewer'
import { isStringLight, LightSettings } from '@xiaohai/pascal-string-lights/schema'
import { useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'

const vector = z.tuple([z.number(), z.number(), z.number()])
const lamp = LightSettings.pick({
  lens: true,
  jacket: true,
  wire: true,
  cableColor: true,
  cableRadius: true,
  bulbHead: true,
  bulbSize: true,
  asset: true,
  modelScale: true,
  colors: true,
  colorRule: true,
  blockSize: true,
  brightness: true,
  reachScale: true,
  effect: true,
  effectSpeed: true,
  playbackRate: true,
  blinkShare: true,
  followSun: true,
})
const shot = z.object({
  name: z.string(),
  pose: z.object({
    position: vector,
    target: vector,
    projection: z.enum(['perspective', 'orthographic']),
    fov: z.number().positive().lt(180).optional(),
    viewWidth: z.number().positive().optional(),
  }),
  look: z.unknown(),
  fill: z.number(),
  enabled: z.boolean(),
  sky: EnvironmentConfigurationSchema.shape.sky,
  weather: EnvironmentConfigurationSchema.shape.weather,
  skyEnabled: z.boolean(),
  lamps: z.record(z.string(), lamp),
})

export function EnvironmentViews({ site, zh }: { site: SiteNode; zh: boolean }) {
  const [selected, select] = useState(0)
  const current = useRef<CameraPose | null>(null)
  useEffect(
    () =>
      subscribeCameraPose((p) => {
        current.current = p
      }),
    [],
  )
  const [name, setName] = useState('')
  const shots = useMemo(
    () => z.array(shot).safeParse(site.metadata.lightingShots).data ?? [],
    [site.metadata.lightingShots],
  )
  function write(list: typeof shots) {
    const s = useScene.getState(),
      n = s.nodes[site.id]
    if (!s.readOnly && n?.type === 'site')
      s.updateNode(n.id, { metadata: { ...n.metadata, lightingShots: list } })
  }
  function save() {
    if (!current.current) return
    const s = useScene.getState(),
      env = useEnvironmentStore.getState()
    const { sky, weather } = exportEnvironmentConfiguration()
    const lamps: Record<string, z.infer<typeof lamp>> = {}
    for (const n of Object.values(s.nodes) as unknown[])
      if (isStringLight(n)) lamps[n.id] = lamp.parse(n)
    const next = {
      name: name.trim() || (zh ? '机位 ' : 'View ') + (shots.length + 1),
      pose: current.current,
      look: normalizeSceneLook(site.metadata.sceneLook),
      fill: normalizeEnvironmentBrightness(site.metadata.environmentBrightness),
      enabled: env.environmentEnabled,
      skyEnabled: env.skyEnabled,
      sky,
      weather,
      lamps,
    }
    write([...shots, next])
    select(shots.length)
    setName('')
  }
  function restore(view: (typeof shots)[number]) {
    const s = useScene.getState(),
      n = s.nodes[site.id]
    if (s.readOnly || n?.type !== 'site') return
    const config = exportEnvironmentConfiguration()
    const environment = {
      enabled: view.enabled,
      configuration: {
        ...config,
        sky: view.sky,
        weather: view.weather,
        visibility: { ...config.visibility, sky: view.skyEnabled },
      },
    }
    const metadata = {
      ...n.metadata,
      environment,
      environmentBrightness: view.fill,
      sceneLook: normalizeSceneLook(view.look),
    }
    // Restore only light parameters on surviving IDs. Never replay paths or host transforms.
    const patches = Object.entries(view.lamps).flatMap(([key, data]) => {
      const id = key as AnyNodeId
      if (!isStringLight(s.nodes[id])) return []
      return [
        {
          id,
          data: {
            ...data,
            bulbHead: data.bulbHead,
            blinkShare: data.blinkShare,
            followSun: data.followSun,
          } as unknown as Partial<AnyNode>,
        },
      ]
    })
    s.updateNodes([{ id: site.id, data: { metadata } }, ...patches])
    emitter.emit('camera-controls:apply-pose', view.pose)
  }
  const index = Math.min(shots.length - 1, selected)
  const view = shots[index]
  return (
    <>
      <div className="flex min-w-0 gap-2">
        <input
          className={SELECT_CLASS}
          aria-label={zh ? '机位名称' : 'View name'}
          placeholder={zh ? '机位名称' : 'View name'}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="button" className={BUTTON_CLASS + ' shrink-0'} onClick={save}>
          {zh ? '保存' : 'Save'}
        </button>
      </div>
      {view && (
        <>
          <ChoiceMenu
            aria-label={zh ? '已存机位' : 'Saved views'}
            className={SELECT_CLASS}
            value={index}
            onPick={(value) => select(Number(value))}
          >
            {shots.map((shot, i) => (
              <Choice key={i} value={i}>
                {shot.name}
              </Choice>
            ))}
          </ChoiceMenu>
          <div className="grid grid-cols-2 gap-2">
            <button className={BUTTON_CLASS} type="button" onClick={() => restore(view)}>
              {zh ? '调用' : 'Recall'}
            </button>
            <button
              className={BUTTON_CLASS}
              type="button"
              onClick={() => write(shots.filter((_, i) => i !== index))}
            >
              {zh ? '移除' : 'Remove'}
            </button>
          </div>
        </>
      )}
    </>
  )
}
