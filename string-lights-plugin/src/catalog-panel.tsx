'use client'
import { InstallScopeControls } from './install-scope'
import { emitter, type NodeEvent, type AnyNodeId, useScene } from '@pascal-app/core'
import {
  preloadRegistryToolModules,
  useEditor,
  useInteractionScope,
  useSidebarStore,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Moon, Plus, Sun } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { commitLight } from './commands'
import { LightControls, useText } from './controls'
import { chooseFace, isReviewing } from './install-plan'
import { startSelection } from './host-install'
import { mountKind } from './quick-layout'
import LayerList from './layer-list'
import { StrandTabs, useStrandTab } from './strand-tabs'
import { PlacedLights } from './placed-lights'
import { Destination } from './layer-actions'
import { installationGroup, useLayerView } from './light-layers'
import { InstalledLights } from './installed-lights'
import { installedLights } from './installed'
import { GroupControls } from './group-controls'
import { LightCameraViews } from './light-camera-views'
import { BulbModelPicker } from './model-picker'
import { LightColors, ProductGrid } from './products'
import { changeDraftProduct } from './quick-install'
import { chip, InstallParameters, QuickLighting } from './quick-panel'
import { prepareScatterOnModel } from './scatter-selection'
import { isStringLight, LIGHT_KIND, PLUGIN_ID, type LightSettings } from './schema'
import { ZoneButtons } from './zone-controls'
import { setDraft, useLightDraft } from './store'
import { useSupportSelection } from './support-selection'
import { SurfaceControls } from './surface-controls'

export default function LightCatalogPanel() {
  const t = useText(),
    draft = useLightDraft(),
    selection = useViewer((s) => s.selection)
  const scroll = useRef<HTMLDivElement>(null)
  const plan = useEditor((s) => s.viewMode === '2d')
  const tool = useEditor((s) => s.tool),
    drawing = tool === LIGHT_KIND
  const id = selection.selectedIds.length === 1 ? selection.selectedIds[0] : null
  const selected: unknown = useScene((s) => (id ? s.nodes[id as AnyNodeId] : null))
  const zoneHost = useScene((s) =>
    draft.settings.lightZone && draft.automatic ? s.nodes[draft.automatic as AnyNodeId] : null,
  )
  const readOnly = useScene((s) => s.readOnly),
    rendered = useViewer((s) => s.shading === 'rendered' && s.textures && !s.depthMode)
  const editing = !drawing && isStringLight(selected) ? selected : null
  const tab = useStrandTab()
  const review = useLayerView((s) => s.review)
  const layersOpen = useLayerView((s) => s.open)
  const multi = useScene(
    (s) =>
      selection.selectedIds.length > 1 &&
      selection.selectedIds.every((k) => isStringLight(s.nodes[k as AnyNodeId])),
  )
  const list = !drawing && (layersOpen || !!editing || multi)
  const setList = (open: boolean) => {
    if (open === list) return
    useLayerView.setState({ open, group: '', multi: false, solo: null })
    if (!open && (editing || multi)) useViewer.getState().setSelection({ selectedIds: [] })
  }
  const [groups, setGroups] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const installed = useScene((s) => (drawing ? null : installedLights(s.nodes)))
  const disconnected = !editing
    ? (installed?.all.filter(
        (n) => n.parentId === selection.levelId && n.missingSupports?.length,
      ) ?? [])
    : []
  // biome-ignore lint/correctness/useExhaustiveDependencies: each selection, tool and tab starts at the top of its own settings.
  useEffect(() => {
    if (!list) scroll.current?.scrollTo({ top: 0 })
  }, [id, drawing, list, tab, review])
  useEffect(() => {
    if (drawing || list || readOnly || plan) return
    void preloadRegistryToolModules(LIGHT_KIND)
    let active = true
    function preview(host: NodeEvent['node']) {
      if (host.type !== 'item' && !mountKind(host)) return
      // Let both selection routing and the native contact listener finish
      // before switching tools. The initiating release must not draw a point.
      queueMicrotask(() => {
        const editor = useEditor.getState()
        const ids = useViewer.getState().selection.selectedIds
        if (
          !active ||
          ids.length !== 1 ||
          ids[0] !== host.id ||
          editor.mode !== 'select' ||
          editor.activeSidebarPanel !== PLUGIN_ID + ':panel' ||
          useSidebarStore.getState().isCollapsed ||
          useInteractionScope.getState().scope.kind !== 'idle'
        )
          return
        try {
          startSelection(ids)
        } catch (error) {
          useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
        }
      })
    }
    function pick(event: NodeEvent) {
      const pointer = event.nativeEvent
      if (pointer?.shiftKey || pointer?.ctrlKey || pointer?.metaKey || pointer?.altKey) return
      preview(event.node)
    }
    const initial = useViewer.getState().selection.selectedIds
    if (initial.length === 1) {
      const host = useScene.getState().nodes[initial[0] as AnyNodeId]
      if (host) preview(host)
    }
    emitter.on('node:click', pick)
    return () => {
      active = false
      emitter.off('node:click', pick)
    }
  }, [drawing, list, readOnly, plan])
  const value = draft.settings
  const report = (fn: () => void) => {
    try {
      fn()
      useLightDraft.setState({ error: '' })
    } catch (e) {
      useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  const apply = (patch: Partial<LightSettings>) =>
    report(() => {
      if (
        drawing &&
        (patch.fixture ||
          patch.asset !== undefined ||
          (patch.spacing && draft.automatic && value.quickMount === 'path'))
      ) {
        if (draft.automatic && (patch.fixture || patch.asset !== undefined))
          scroll.current?.scrollTo({ top: 0 })
        changeDraftProduct(patch)
        if (
          draft.automatic &&
          draft.points.length &&
          draft.install?.face &&
          !draft.install.editingLine &&
          !draft.install.manual
        )
          chooseFace(draft.install.face, draft.settings.closed)
      } else setDraft(patch)
    })
  return (
    <div
      className="subtle-scrollbar h-full scroll-pb-14 overflow-y-auto text-foreground"
      ref={scroll}
      data-string-light-creator
    >
      <fieldset
        disabled={readOnly}
        inert={readOnly || undefined}
        className="min-w-0 space-y-4 border-0 p-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">{t('灯串', 'String lights')}</h2>
          {list ? (
            <button
              type="button"
              className="flex items-center gap-1 text-xs"
              onClick={() => {
                setList(false)
              }}
            >
              <Plus size={14} />
              {t('新建', 'New')}
            </button>
          ) : null}
          <button
            type="button"
            className="flex items-center gap-1 rounded-lg bg-secondary px-2 py-1.5 text-xs"
            onClick={() => {
              const viewer = useViewer.getState()
              viewer.setModelAppearance('materials')
              viewer.setShading(rendered ? 'solid' : 'rendered')
            }}
          >
            {rendered ? <Sun size={14} /> : <Moon size={14} />}
            {rendered ? t('建模', 'Model') : t('看灯效', 'Render')}
          </button>
        </div>
        {!drawing && !plan && (
          <LightCameraViews onView={() => useLayerView.setState({ open: false })} />
        )}
        {(draft.error || draft.issue) && (
          <p
            role="alert"
            className="rounded-lg bg-red-400/10 p-2 text-xs leading-relaxed text-red-500 dark:text-red-300"
          >
            {draft.error || draft.issue}
          </p>
        )}
        {draft.frameOffer && plan && (
          <button type="button" className={chip + ' w-full'} onClick={draft.frameOffer.accept}>
            {draft.frameOffer.door
              ? t('改挂门框', 'Use door frame')
              : t('改挂窗框', 'Use window frame')}
          </button>
        )}
        {!drawing && (
          <div className="flex rounded-lg bg-secondary p-1 text-xs">
            <button
              type="button"
              aria-pressed={!list}
              className="flex-1 rounded-md py-1.5 aria-pressed:bg-background aria-pressed:shadow-sm"
              onClick={() => setList(false)}
            >
              {t('布置', 'Place')}
            </button>
            <button
              type="button"
              aria-pressed={list}
              className="flex-1 rounded-md py-1.5 aria-pressed:bg-background aria-pressed:shadow-sm"
              onClick={() => setList(true)}
            >
              {t('已安装', 'Installed')}
            </button>
          </div>
        )}
        {drawing && draft.install ? <PlacedLights /> : !list && <StrandTabs />}
        {drawing && isReviewing(draft.install, review) ? null : draft.sampling ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('正在计算枝叶灯位…', 'Placing lights on foliage…')}
          </p>
        ) : list ? (
          <LayerList />
        ) : (
          <>
            {tab === 'install' && (
              <>
                {!draft.nodeId && <Destination />}
                {!drawing && id && <InstalledLights hostId={id} />}
                {disconnected.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-orange-500/40 bg-orange-500/10 p-2 text-xs"
                    onClick={() => {
                      useSupportSelection.getState().select(n.id, n.missingSupports![0]!)
                      useViewer.getState().setSelection({ selectedIds: [n.id as AnyNodeId] })
                    }}
                  >
                    <span className="truncate">{n.name || t('灯串', 'String lights')}</span>
                    <span className="shrink-0">
                      {t('待重挂', 'Reattach')} · {n.missingSupports!.length} →
                    </span>
                  </button>
                ))}
                {drawing && draft.install && <InstallScopeControls />}
                {zoneHost ? (
                  <ZoneButtons
                    host={zoneHost}
                    current={value.lightZone}
                    onError={(error) => useLightDraft.setState({ error })}
                  />
                ) : (
                  <QuickLighting />
                )}
              </>
            )}
            {tab === 'product' && <ProductGrid value={value} change={apply} />}
            <InstallParameters
              tab={tab}
              value={drawing ? { ...value, points: draft.points, anchors: draft.anchors } : value}
              apply={apply}
            />
            {tab === 'light' && <LightColors value={value} change={apply} />}
            {!drawing && tab === 'install' && (
              <details onToggle={(e) => setGroups(e.currentTarget.open)}>
                <summary className="cursor-pointer text-xs font-medium">
                  {t('建筑照明与补装', 'Building lighting')}
                </summary>
                <div className="mt-3">{groups && <GroupControls report={report} />}</div>
              </details>
            )}
            {!drawing && tab !== 'shape' && (
              <details key={tab} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
                <summary className="cursor-pointer text-xs font-medium">
                  {t('专业设置', 'Advanced')}
                </summary>
                {advanced && (
                  <>
                    {tab === 'product' && <BulbModelPicker value={value} onChange={apply} />}
                    <LightControls section={tab} value={value} onChange={apply} />
                    {tab === 'install' && (
                      <>
                        {' '}
                        <SurfaceControls value={value} onChange={apply} />
                        <button
                          type="button"
                          className={chip + ' w-full'}
                          onClick={() =>
                            report(() => {
                              if (!selection.levelId)
                                throw new Error(t('请先选择楼层。', 'Select a level.'))
                              const settings =
                                id && value.mode === 'scatter'
                                  ? prepareScatterOnModel(value, selection.levelId, id)
                                  : value
                              const node = commitLight(
                                settings,
                                selection.levelId,
                                undefined,
                                undefined,
                                installationGroup(),
                              )
                              useViewer
                                .getState()
                                .setSelection({ selectedIds: [node.id as AnyNodeId] })
                            })
                          }
                        >
                          {t('按参数创建', 'Create with settings')}
                        </button>
                      </>
                    )}
                  </>
                )}
              </details>
            )}
          </>
        )}
      </fieldset>
    </div>
  )
}
