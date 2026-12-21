'use client'
import { LayerActions, useActiveGroup } from './layer-actions'
import MultiLightPanel from './multi-light-panel'
import { locked } from './light-layers'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import {
  type AnyNodeId,
  resolvePointAttachment,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import { PanelWrapper } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Cable, Route } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLightAssets } from './assets'
import { BlendControls } from './blend-controls'
import { editableEaveBoundary, editableWallBoundary, splitEavePreview } from './boundary-refit'
import { socketSnap } from './bulb-shape'
import { updateLight } from './commands'
import { LightControls, useText } from './controls'
import { beginLightDrawing } from './drawing-session'
import { EffectPlaybackContext } from './effect-playback'
import { isFoliage } from './foliage'
import { automaticFrame } from './frame-guide'
import { StrandTabs, useStrandTab } from './strand-tabs'
import { canReshape, liftLine, lineHeight } from './placed-edit'
import { VerticalSlider } from './vertical-slider'
import { HeightStrip } from './height-strip'
import { STRING_LIGHT_ICON } from './icon'

import { makeLayout } from './layout'
import { isBrokenSpan, reshapeKnot } from './light-path'
import { BulbModelPicker } from './model-picker'
import { bendAroundOpenings, canBendAround } from './opening-detour'
import { ProductGrid, LightColors } from './products'
import { mountKind } from './quick-layout'
import { chip, InstallParameters } from './quick-panel'
import { isStringLight, type LightSettings } from './schema'
import { useLightDraft } from './store'
import { currentSupportPath, insertLightKnot } from './support-edit'
import { SupportEditor } from './support-editor'
import { removeSupport } from './support-operations'
import { useSupportSelection } from './support-selection'
import { SurfaceControls } from './surface-controls'
import { SurfaceLayoutControls } from './surface-layout-controls'
import { useLightEnvironment } from './use-light-environment'

export default function LightPanel() {
  const tab = useStrandTab()
  const id = useViewer((s) => s.selection.selectedIds[0])
  const nodes = useScene((s) => s.nodes)
  const node: unknown = id ? nodes[id as AnyNodeId] : undefined
  const override = useLiveNodeOverrides((s) => (id ? s.overrides.get(id) : undefined))
  const mounted = useLightAssets((s) => (id ? s.mounted[id] : undefined))
  const actionError = useLightDraft((s) => s.error)
  const readOnly = useScene((s) => s.readOnly),
    [failure, report] = useState<{ node: unknown; error: string }>(),
    t = useText()
  const error = failure?.error
  const setError = (issue: string) => report(issue ? { node, error: issue } : undefined)
  useEffect(() => {
    if (!failure || failure.node === node) return
    report(undefined)
  }, [node, failure])
  useEffect(() => {
    return () => {
      if (id) useLiveNodeOverrides.getState().clear(id)
    }
  }, [id])
  useLightEnvironment(isStringLight(node) ? node : undefined)
  const activeGroup = useActiveGroup(isStringLight(node) ? [node] : [])
  const selected = useSupportSelection((s) => (s.nodeId === id ? s.index : 0))
  if (!isStringLight(node)) return null
  const snap = mounted && mounted.src === node.asset?.src ? socketSnap(node) : undefined
  const index = Math.min(node.points.length - 1, selected)
  const live = currentSupportPath(node)
  const effective = { ...live, ...override }
  const layout = makeLayout(effective, nodes)
  const blocked = layout.blockedSpans
  const label = node.name || t('灯串', 'String lights')
  const attachmentBroken =
    node.anchors.some((a) => a.attachment && !resolvePointAttachment(a.attachment, nodes)) ||
    !!(
      node.scatterAttachment &&
      (!nodes[node.scatterAttachment.nodeId as AnyNodeId] ||
        node.scatterAttachment.points.some(
          (p) => p.attachment && !resolvePointAttachment(p.attachment, nodes),
        ))
    )
  const frame = attachmentBroken ? undefined : automaticFrame(node, nodes)
  const wallOutline = attachmentBroken ? undefined : editableWallBoundary(node, nodes)
  const eave = attachmentBroken ? undefined : editableEaveBoundary(node, nodes)
  const split = !attachmentBroken && !eave ? splitEavePreview(node, nodes) : undefined
  const owner = live.anchors[0]?.nodeId as AnyNodeId | undefined
  const refit =
    owner &&
    !attachmentBroken &&
    !live.foliage &&
    !live.lightZone &&
    !live.blend &&
    live.mode === 'path' &&
    live.fixture === 'strand' &&
    !live.canopy &&
    !live.winding &&
    live.points.length === live.anchors.length &&
    live.anchors.every((a) => a.nodeId === owner) &&
    isFoliage(mountKind(nodes[owner]))
  const locate = (button: HTMLElement, k: number) => {
    const panel = button.closest('[data-inspector-panel]')?.getBoundingClientRect()
    useSupportSelection.getState().select(node.id, k, panel)
  }
  const commit = (patch: Partial<LightSettings>) => {
    try {
      updateLight(node.id, patch)
      useLiveNodeOverrides.getState().clear(node.id)
      setError('')
      useLightDraft.setState({ error: '' })
    } catch (e) {
      useLiveNodeOverrides.getState().clear(node.id)
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <PanelWrapper
      defaultExpanded
      width={344}
      title={
        live.missingSupports?.length
          ? t('待重挂 · ', 'Reattach · ') + label
          : blocked?.length
            ? t('有遮挡 · ', 'Obstructed · ') + label
            : label
      }
      icon={<img src={STRING_LIGHT_ICON} alt="" className="h-6 w-6 object-contain" />}
      onClose={() => useViewer.getState().setSelection({ selectedIds: [] })}
    >
      {(error || actionError) && (
        <div className="sticky top-0 z-10 border-b border-border/60 bg-background px-3 py-2 text-xs leading-relaxed">
          <p role="alert" className="text-destructive">
            {error || actionError}
          </p>
        </div>
      )}
      {attachmentBroken && (
        <p role="status" className="px-3 py-2 text-xs text-destructive">
          {t(
            node.mode === 'scatter'
              ? '附着模型已改变或被移除，请选择模型重新布灯。'
              : '附着表面已改变或被移除，请拖动挂点重新吸附，或使用「移到表面」。',
            node.mode === 'scatter'
              ? 'The attached model changed or was removed. Select a model and scatter again.'
              : 'An attachment surface changed or was removed. Reattach supports or use Move to surface.',
          )}
        </p>
      )}
      {activeGroup ? (
        <MultiLightPanel nodes={[node]} />
      ) : (
        <>
          <StrandTabs />
          <fieldset disabled={readOnly} className="px-3 pt-2">
            <details key={node.id} open={locked(node) || undefined}>
              <summary className="cursor-pointer py-1 text-xs text-muted-foreground">
                {t('图层与编组', 'Layers & groups')}
              </summary>
              <LayerActions key={node.id} rows={[node]} />
            </details>
          </fieldset>
          <fieldset
            disabled={readOnly || locked(node)}
            inert={readOnly || locked(node) || undefined}
            className="min-w-0 border-0 p-0 disabled:opacity-50 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-40"
          >
            <div className="space-y-3 p-3">
              {node.lightZone && (
                <>
                  <div className="truncate text-sm font-medium">{node.lightZone.label}</div>
                </>
              )}
              {tab === 'install' && layout.length > 0 && !node.foliage && (
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {t(
                      node.fixture === 'curtain' || node.fixture === 'icicle'
                        ? '上沿长度'
                        : '安装路径',
                      'Path',
                    )}
                  </span>
                  <span className="tabular-nums text-foreground">{layout.length.toFixed(3)} m</span>
                </div>
              )}
              {tab === 'product' && (
                <ProductGrid key={'product-' + node.id} value={node} change={commit} />
              )}
              <InstallParameters
                tab={tab}
                key={`install-${node.id}`}
                value={effective}
                apply={commit}
                preview={(patch) => useLiveNodeOverrides.getState().set(node.id, patch)}
              />
              {tab === 'light' && (
                <LightColors
                  key={node.id + 'colors'}
                  value={effective}
                  change={commit}
                  preview={(patch) => useLiveNodeOverrides.getState().set(node.id, patch)}
                />
              )}
              {!!live.missingSupports?.length && (
                <div className="rounded-lg border border-orange-500/40 bg-orange-500/10 p-2 text-xs">
                  <p>
                    {t(
                      '拖动橙色挂点，重新吸附到表面。',
                      'Drag an orange support to a new surface.',
                    )}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-1">
                    {live.missingSupports.map((k) => (
                      <button
                        type="button"
                        className={chip}
                        key={k}
                        onClick={(e) => locate(e.currentTarget, k)}
                      >
                        {t('待重挂', 'Reattach')} {k + 1}
                      </button>
                    ))}
                    {!live.canopy &&
                      live.missingSupports.includes(index) &&
                      live.points.length > 2 && (
                        <button
                          type="button"
                          className={chip}
                          onClick={() => commit(removeSupport(live, index))}
                        >
                          {!live.closed && (index === 0 || index === live.points.length - 1)
                            ? t('移除断点', 'Trim end')
                            : t('尝试跨接', 'Bridge gap')}
                        </button>
                      )}
                  </div>
                </div>
              )}
              {layout.coveredEave && (
                <p className="text-xs text-muted-foreground" role="status">
                  {layout.runs.length
                    ? t('只在本屋面外露的檐边布灯。', 'Only exposed edges are lit.')
                    : t(
                        '屋檐已被覆盖，分开后自动恢复。',
                        'Lights will return when this roof is uncovered.',
                      )}
                </p>
              )}
              {!!layout.roofColumns && (
                <p className="text-xs text-muted-foreground" role="status">
                  {t(
                    layout.roofColumns + ' 列已避开下层屋面，原垂长已保留。',
                    layout.roofColumns +
                      ' drops adjusted for the roof below. Original length retained.',
                  )}
                </p>
              )}
              {layout.warnings.length > 0 && (
                <div
                  role="status"
                  className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/10 p-2 text-xs leading-relaxed"
                >
                  {layout.warnings.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                  {!!blocked?.length && !attachmentBroken && !live.missingSupports?.length && (
                    <div className="space-y-2">
                      {canBendAround(live) && (
                        <button
                          type="button"
                          className={chip + ' w-full'}
                          title={t(
                            '一起调整受挡的弧线，必要时将门窗框上的挂点向外移，最多 2.5 厘米。',
                            'Bend obstructed spans together. Frame offsets can increase by up to 2.5 cm.',
                          )}
                          onClick={() => {
                            const patch = bendAroundOpenings(live, nodes, blocked)
                            if (patch) commit(patch)
                            else
                              setError(
                                t(
                                  '没有找到可用弧线，请拖动受挡段的挂点。',
                                  'No clear arc found. Drag a support on the obstructed span.',
                                ),
                              )
                          }}
                        >
                          <Route aria-hidden className="size-4" />
                          {t('自动绕开', 'Bend around')}
                        </button>
                      )}
                      {blocked.length <= 4 ? (
                        <div className="flex items-center gap-1">
                          <span className="shrink-0 pr-1">{t('挂点', 'Knots')}</span>
                          {blocked.map((k) => (
                            <button
                              type="button"
                              key={k}
                              aria-pressed={index === k}
                              className={chip + ' whitespace-nowrap tabular-nums'}
                              onClick={(e) => locate(e.currentTarget, k)}
                            >
                              {k + 1}–{((k + 1) % live.points.length) + 1}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <ChoiceMenu
                          aria-label={t('定位受挡段', 'Locate an obstructed span')}
                          className="h-8 w-full rounded-lg bg-secondary px-2"
                          value={blocked.includes(index) ? index : ''}
                          onPick={(picked, trigger) => locate(trigger, Number(picked))}
                        >
                          <Choice value="" disabled>
                            {t('定位受挡段', 'Locate an obstructed span')}
                          </Choice>
                          {blocked.map((k) => (
                            <Choice key={k} value={k}>
                              {t('挂点', 'Knots')} {k + 1}–{((k + 1) % live.points.length) + 1}
                            </Choice>
                          ))}
                        </ChoiceMenu>
                      )}
                    </div>
                  )}
                </div>
              )}
              {tab === 'product' && snap && node.asset && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span role="status">
                    {t('接线点距灯体', 'Gap to body')} {(snap.distance * 100).toFixed(1)} cm
                  </span>
                  <button
                    type="button"
                    className={chip + ' flex-none'}
                    title={t(
                      '将整串接线点贴到最近的模型表面',
                      'Snap all sockets to the nearest model surface',
                    )}
                    onClick={() =>
                      commit({ asset: { ...node.asset!, connection: snap.connection } })
                    }
                  >
                    <Cable size={14} />
                    {t('贴到灯体', 'Snap to body')}
                  </button>
                </div>
              )}
              {tab === 'install' && (
                <>
                  {owner && (frame || refit) && (
                    <button
                      type="button"
                      className={chip + ' w-full'}
                      onClick={() => {
                        try {
                          beginLightDrawing([owner], 'auto', node)
                        } catch (e) {
                          setError(e instanceof Error ? e.message : String(e))
                        }
                      }}
                    >
                      {frame
                        ? node.quickMount === 'door'
                          ? t('调整门框范围', 'Edit door outline')
                          : t('调整窗框范围', 'Edit window outline')
                        : t('按枝叶重新贴合', 'Refit to foliage')}
                    </button>
                  )}
                  {(eave || split || wallOutline) && (
                    <button
                      type="button"
                      className={chip + ' w-full'}
                      onClick={() =>
                        beginLightDrawing(
                          undefined,
                          'auto',
                          split ?? { ...node, boundary: wallOutline ?? eave },
                        )
                      }
                    >
                      {split
                        ? t('分层重挂预览', 'Preview separate eaves')
                        : wallOutline
                          ? t('调整墙面范围', 'Edit wall run')
                          : t('调整屋檐范围', 'Edit eaves')}
                    </button>
                  )}
                  {(node.foliage ||
                    node.quickMount === 'rim' ||
                    node.quickMount === 'fence' ||
                    node.quickMount === 'gazebo') &&
                    node.surfaceTargets[0] && (
                      <button
                        type="button"
                        className={chip + ' w-full'}
                        onClick={() => beginLightDrawing(undefined, 'auto', node)}
                      >
                        {node.quickMount === 'rim'
                          ? t('调整物品外沿', 'Edit rim')
                          : node.quickMount === 'fence'
                            ? t('调整横杆位置', 'Adjust rail position')
                            : node.quickMount === 'gazebo'
                              ? t('调整横梁范围', 'Edit beams')
                              : t('调整枝叶范围', 'Edit foliage coverage')}
                      </button>
                    )}
                  {live.quickMount !== 'wall' && live.quickMount !== 'eave' && canReshape(live) && (
                    <VerticalSlider
                      key={node.id}
                      height={lineHeight(live)}
                      move={(dy, preview) => {
                        const patch = liftLine(live, dy)
                        if (preview) useLiveNodeOverrides.getState().set(node.id, patch)
                        else commit(patch)
                      }}
                    />
                  )}
                  {(live.quickMount === 'wall' || live.quickMount === 'eave') && (
                    <HeightStrip
                      key={'height-' + live.id}
                      value={{ ...live, ...override }}
                      apply={commit}
                      preview={(patch) => useLiveNodeOverrides.getState().set(live.id, patch)}
                    />
                  )}
                  {node.mode === 'path' && !node.foliage && !node.winding && !node.canopy && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <ChoiceMenu
                          aria-label={t('路径节点', 'Knot')}
                          className="h-8 rounded-lg bg-secondary px-2 text-xs"
                          value={index}
                          onPick={(picked, trigger) => locate(trigger, Number(picked))}
                        >
                          {Array.from(live.points.keys()).map((i) => (
                            <Choice key={i} value={i}>
                              {t('挂点', 'Knot')} {i + 1}
                            </Choice>
                          ))}
                        </ChoiceMenu>
                        <button
                          type="button"
                          className={chip}
                          onClick={() => commit(reshapeKnot(live, index, 'smooth'))}
                        >
                          {t('平滑', 'Smooth')}
                        </button>
                        <button
                          type="button"
                          className={chip}
                          onClick={() => commit(reshapeKnot(live, index, 'corner'))}
                        >
                          {t('折角', 'Corner')}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          className={chip}
                          disabled={
                            live.points.length >= 512 ||
                            isBrokenSpan(
                              live,
                              Math.min(index, live.points.length - (live.closed ? 1 : 2)),
                            )
                          }
                          onClick={() => {
                            const i = Math.min(index, live.points.length - (live.closed ? 1 : 2))
                            commit(insertLightKnot(live, i))
                            useSupportSelection.getState().select(node.id, i + 1)
                          }}
                        >
                          {t('插入点', 'Insert')}
                        </button>
                        <button
                          type="button"
                          className={chip}
                          disabled={live.points.length <= (live.closed ? 3 : 2)}
                          onClick={() => commit(removeSupport(live, index))}
                        >
                          {t('删除点', 'Remove')}
                        </button>
                        <button
                          type="button"
                          className={chip}
                          disabled={live.points.length < 3}
                          onClick={() => commit({ closed: !live.closed })}
                        >
                          {live.closed ? t('断开', 'Open') : t('闭合', 'Close')}
                        </button>
                        <button
                          type="button"
                          className={chip}
                          onClick={() => {
                            try {
                              beginLightDrawing(undefined, 'bezier', node)
                            } catch (e) {
                              setError(e instanceof Error ? e.message : String(e))
                            }
                          }}
                        >
                          {t('继续布置', 'Extend')}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            {tab === 'install' && <SupportEditor key={node.id} node={node} onChange={commit} />}
            {tab === 'install' && !node.foliage && (
              <details>
                <summary className="cursor-pointer p-3 text-xs font-medium">
                  {t('贴合、缠绕与天幕', 'Surface, wrap & canopy')}
                </summary>
                <SurfaceControls value={node} onChange={commit} />
                <SurfaceLayoutControls
                  value={node}
                  nodeId={node.id}
                  parentId={node.parentId}
                  onApply={(patch) => {
                    updateLight(node.id, patch)
                    useLiveNodeOverrides.getState().clear(node.id)
                  }}
                />
                <BlendControls key={`blend-${node.id}`} node={node} onChange={commit} />
              </details>
            )}
            {tab !== 'shape' && (
              <details key={tab}>
                <summary className="cursor-pointer p-3 text-xs font-medium">
                  {tab === 'light'
                    ? t('灯光预设', 'Lighting presets')
                    : tab === 'product'
                      ? t('模型与线材设置', 'Model & wire')
                      : t('专业设置', 'Advanced')}
                </summary>
                <EffectPlaybackContext.Provider value={node.id}>
                  {tab === 'product' && (
                    <BulbModelPicker value={node} installedId={node.id} onChange={commit} />
                  )}
                  <LightControls
                    section={tab}
                    value={effective}
                    onChange={commit}
                    onPreview={(patch) => useLiveNodeOverrides.getState().set(node.id, patch)}
                    onCommit={commit}
                    editPoints
                  />
                </EffectPlaybackContext.Provider>
              </details>
            )}
          </fieldset>
        </>
      )}
    </PanelWrapper>
  )
}
