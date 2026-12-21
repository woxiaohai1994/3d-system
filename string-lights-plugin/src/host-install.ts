import { type AnyNodeId, resolveLevelId, sceneRegistry, useScene } from '@pascal-app/core'
import { useEditor, useInteractionScope, useSidebarStore } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { beginLightDrawing, exitLightDrawing } from './drawing-session'
import { installedLights } from './installed'
import { locked } from './light-layers'
import { currentSupportPath } from './support-edit'
import { selectedContact } from './host-click'
import { readLightZones, zoneAccepts } from './light-zones'
import { acceptsMount, selectedMount } from './mount-picker'
import { previewHost, previewPlant } from './quick-install'
import { bulbLook, mountKind } from './quick-layout'
import { LIGHT_KIND, PLUGIN_ID, parseLightSettings } from './schema'
import { isFoliage } from './foliage'
import { buildingFor } from './groups'
import { Ray, Vector3 } from 'three'
import { pickRow, repeatedSurfaces } from './repeated-surface'
import { createFaceFollower } from './face-outline'
import { chooseFace, choosePart, hasOutside, type InstallScope } from './install-plan'
import { modelParts, partAt, partCorners } from './model-parts'
import { setDraft, useLightDraft } from './store'
import { previewZone } from './zone-install'

export function startSelection(input: readonly string[]) {
  const { nodes } = useScene.getState()
  const selected = [...new Set(input)]
  const id = selected[0]
  const first = nodes[id as AnyNodeId]
  if (!id || !first) throw Error('请先选中物品。')
  if (first.type === 'building') {
    const windows = Object.values(nodes).filter(
      (n) =>
        n.type === 'window' &&
        n.visible &&
        hasOutside(n, nodes) &&
        buildingFor(nodes, n.id) === first,
    )
    if (!windows.length) throw Error('没有找到外窗，请展开建筑选择具体部位。')
    return startHostInstall(
      windows[0]!.id,
      undefined,
      windows.map((n) => n.id),
      'building',
    )
  }
  return startHostInstall(id, undefined, selected)
}

export function startHostInstall(
  hostId: string,
  zoneId?: string,
  selected = [hostId],
  scope: InstallScope['scope'] = selected.length > 1 ? 'selected' : 'single',
) {
  const { nodes, readOnly } = useScene.getState()
  const host = nodes[hostId as AnyNodeId]
  const zones = readLightZones(host)
  const zone = zoneId
    ? zones.find((z) => z.id === zoneId)
    : (zones.find((z) => zoneAccepts(z, useLightDraft.getState().settings.fixture)) ?? zones[0])
  if (zoneId && !zone) throw new Error('请重新选择布灯部位。')
  const kind = zone ? undefined : mountKind(host)
  if (!host) throw new Error('找不到目标物品。')
  if (
    readOnly ||
    useEditor.getState().tool === LIGHT_KIND ||
    useInteractionScope.getState().scope.kind !== 'idle'
  )
    throw new Error('请先结束当前操作。')
  const viewer = useViewer.getState()
  const levelId = resolveLevelId(host, nodes)
  const level = levelId && nodes[levelId as AnyNodeId]
  if (!level || level.type !== 'level') throw new Error('找不到物品所在楼层。')
  const contact = selectedContact(host)
  const editor = useEditor.getState()
  const previousView = editor.viewMode
  if (previousView === '2d') editor.setViewMode('3d')
  if (level.id !== viewer.selection.levelId) {
    const building = level.parentId && nodes[level.parentId as AnyNodeId]
    if (!building || building.type !== 'building') throw new Error('找不到物品所在建筑。')
    viewer.setSelection({ buildingId: building.id, levelId: level.id })
  }
  try {
    beginLightDrawing(undefined, 'auto')
    const s = useLightDraft.getState().settings
    if (kind === 'path' && s.fixture !== 'stake')
      setDraft({ ...bulbLook('c9', true), fixture: 'stake', spacing: 0.32 })
    else if (kind && (!acceptsMount(kind, s.fixture) || (isFoliage(kind) && s.bulbHead === 's14')))
      setDraft({ ...bulbLook('mini'), fixture: 'strand', spacing: 0.1 })
    const root = sceneRegistry.nodes.get(host.id)
    const parts = host.type === 'item' && !zone && !kind && root ? modelParts(root) : undefined
    const install: InstallScope = {
      selected,
      scope,
      excluded: [],
      focus: false,
      parts,
      rows: parts && root ? repeatedSurfaces(root) : undefined,
      previousView,
    }
    const index = installedLights(nodes)
    const existing: NonNullable<InstallScope['existing']> = {}
    for (const id of selected) {
      for (const light of index.byHost.get(id) ?? []) {
        if (existing[light.id] || locked(light) || !light.parentId) continue
        existing[light.id] = {
          id,
          key: light.id,
          levelId: light.parentId,
          label: light.name || '灯串',
          settings: parseLightSettings(currentSupportPath(light)),
        }
      }
    }
    install.existing = existing
    useLightDraft.setState({ install })
    useLightDraft.setState({
      direct:
        kind === 'column' ? 'column' : kind === 'window' || kind === 'door' ? 'opening' : 'host',
    })
    const authored =
      host.type === 'item' && sceneRegistry.nodes.get(host.id)?.userData.decorationGuide
    const plant = !zone && !authored && isFoliage(kind) && typeof window !== 'undefined'
    const target =
      !plant &&
      !zone &&
      !authored &&
      contact &&
      selectedMount(
        { targetId: host.id, point: contact.point, normal: contact.normal },
        contact.towardEye,
      )
    if (plant) previewPlant(host.id)
    else if (zone) previewZone(host.id, zone.id)
    else if (!kind) {
      const eye = contact?.towardEye
      const row =
        contact && eye && install.rows?.length && s.fixture !== 'stake'
          ? pickRow(
              install.rows,
              new Ray(new Vector3(...contact.point).add(eye), eye.clone().negate()),
              1,
            )
          : undefined
      const part = row ? undefined : (partAt(parts ?? [], contact?.object) ?? parts?.[0])
      if (!part && parts && s.fixture !== 'stake') {
        const face =
          row ??
          (contact?.object &&
            eye &&
            createFaceFollower()(
              { object: contact.object, faceIndex: contact.faceIndex, point: contact.point },
              new Ray(new Vector3(...contact.point).add(eye), eye.clone().negate()),
            ))
        if (face) chooseFace(face)
        else choosePart()
      } else {
        const flip =
          part &&
          contact?.towardEye &&
          partCorners(part, false, 0).normal.dot(contact.towardEye) < 0
        choosePart(part, !!flip, part ? undefined : 'line')
      }
    } else if (target) target.apply()
    else previewHost(host.id)
    useEditor.getState().setActiveSidebarPanel(PLUGIN_ID + ':panel')
    useSidebarStore.getState().setIsCollapsed(false)
  } catch (error) {
    exitLightDrawing()
    if (previousView === '2d') editor.setViewMode('2d')
    useViewer.getState().setSelection(viewer.selection)
    throw error
  }
}
