'use client'

import { type AnyNodeId, useScene } from '@pascal-app/core'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pascal-app/editor/ui/dialog'
import { Check, LockKeyhole, MousePointer2, Undo2, X } from 'lucide-react'
import { useLayerView } from './light-layers'
import { undoLineEdit } from './placed-edit'
import { lineOffset } from './face-outline'
import {
  changedRows,
  isReviewing,
  finishPlacedOnly,
  frameLine,
  alreadyPlaced,
  installationRows,
} from './install-plan'
import { neededSupports } from './canopy'
import { useText } from './controls'
import {
  exitLightDrawing,
  finishLightDrawing,
  undoDrawingPoint,
  placeLightLine,
  undoPlacedLine,
} from './drawing-session'
import { followsFace, useLightDraft } from './store'

const action =
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-secondary disabled:opacity-50'
const primary =
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-violet-500 disabled:opacity-50'

// This is mounted by the editor in place of its modelling toolbar. It must
// remain usable when the settings panel scrolls, collapses or changes tabs.
export default function DraftActions() {
  const draft = useLightDraft(),
    t = useText()
  const s = draft.settings
  const count = draft.points.length
  const start = draft.extension?.count === count
  const target = useScene(({ nodes }) => {
    const id = draft.automatic ?? draft.install?.selected[0]
    const n = id && nodes[id as AnyNodeId]
    if (!n) return ''
    const roof = n.type === 'roof-segment' && n.parentId && nodes[n.parentId as AnyNodeId]
    return (roof && roof.name) || n.name || ''
  })
  const rows = installationRows(
    draft,
    useScene((s) => s.nodes),
  )
  const placed = !!draft.install?.lines?.length
  const review = useLayerView((s) => s.review)
  const reviewing = isReviewing(draft.install, review)
  const edited = changedRows(draft.install).length > 0
  const ready = finishPlacedOnly(draft, review)
    ? placed || edited
    : (!rows.length || rows.some((r) => r.settings)) &&
      count >= (s.canopy ? neededSupports(s.canopy) : 2) &&
      !(draft.automatic && draft.issue) &&
      !draft.showOriginal &&
      !!draft.finish
  const dismiss = () => useLightDraft.setState({ confirmExit: false })
  const label = draft.contour
    ? t('沿轮廓', 'On outline')
    : rows.length > 1
      ? t('批量安装', 'Batch installation')
      : (start ? t('接着画', 'Extend') : target) || t('装灯模式', 'Lighting mode')
  const range = reviewing
    ? ''
    : count &&
        draft.install?.face?.section &&
        !draft.install.editingLine &&
        !draft.install.manual &&
        !s.closed
      ? t(' · 距原边 ', ' · Offset ') + (lineOffset(draft.install.face) * 100).toFixed(1) + ' cm'
      : s.quickMount === 'eave' && s.boundary
        ? s.boundary.range === 'loop'
          ? t(' · 全部外露边', ' · All exposed')
          : t(' · 第 ' + (s.boundary.edge + 1) + ' 边', ' · Edge ' + (s.boundary.edge + 1))
        : ''
  return (
    <>
      <fieldset
        data-light-actions
        aria-label={t('装灯操作', 'Lighting controls')}
        className="flex w-max max-w-[96vw] items-center gap-1 whitespace-nowrap p-1.5"
      >
        {(draft.error || (draft.automatic && draft.issue)) && (
          <div className="absolute bottom-full left-1/2 mb-2 w-max max-w-[min(90vw,26rem)] -translate-x-1/2 whitespace-normal rounded-xl border border-border bg-background px-3 py-2 text-sm shadow-md">
            {draft.error || draft.issue}
          </div>
        )}
        <span
          className="hidden max-w-56 truncate border-border border-r px-3 text-sm tabular-nums md:block"
          title={label + range}
        >
          {(draft.automatic || draft.install) && (
            <LockKeyhole className="mr-1.5 inline-block" size={14} />
          )}
          {label}
          {s.lightZone && ' · ' + s.lightZone.label}
          {range}
        </span>
        <button type="button" className={action} onClick={() => draft.cancel?.()}>
          <X size={15} />
          {draft.direct ? t('退出装灯', 'Exit') : t('取消', 'Cancel')}
        </button>
        {draft.install?.undoEdit ? (
          <button type="button" className={action} onClick={undoLineEdit}>
            <Undo2 size={15} /> {t('撤销调整', 'Undo edit')}
          </button>
        ) : (
          placed && (
            <button type="button" className={action} onClick={undoPlacedLine}>
              <Undo2 size={15} /> {t('撤回上一条', 'Undo last line')}
            </button>
          )
        )}
        {draft.automatic && !draft.nodeId && !placed && !edited && !reviewing && (
          <button type="button" className={action} onClick={() => exitLightDrawing()}>
            <MousePointer2 size={15} />
            {t('重选物品', 'Choose another object')}
          </button>
        )}
        {draft.contour && (
          <button
            type="button"
            className={action}
            onClick={() =>
              useLightDraft.setState({
                contour: undefined,
                contourUndo: undefined,
                issue: '',
                feedback: null,
              })
            }
          >
            {t('解除轮廓', 'Release outline')}
          </button>
        )}
        {!draft.automatic && count > 0 && (
          <button type="button" className={action} onClick={undoDrawingPoint}>
            <Undo2 size={15} />
            {start && draft.extension?.owner
              ? t('返回轮廓', 'Back')
              : s.canopy
                ? t('退一步', 'Undo')
                : draft.shape
                  ? t('返回', 'Back')
                  : t('退一点', 'Undo')}
          </button>
        )}
        {(draft.install?.manual === 'line' || frameLine(draft) || followsFace(draft)) &&
          !draft.nodeId &&
          !reviewing &&
          count >= 2 && (
            <button
              type="button"
              className={action}
              disabled={!!draft.issue || (!ready && !followsFace(draft)) || alreadyPlaced(draft)}
              onClick={placeLightLine}
            >
              {followsFace(draft) ? t('固定这条', 'Place line') : t('再加一条', 'Add another')}
            </button>
          )}
        {(count > 0 || placed || edited) && (
          <button
            type="button"
            data-finish-light
            disabled={!ready}
            className={primary}
            onClick={() => draft.finish?.()}
          >
            <Check size={17} />
            {t('完成', 'Finish')}
          </button>
        )}
      </fieldset>
      <Dialog
        open={!!draft.confirmExit}
        onOpenChange={(open) => {
          if (!open) dismiss()
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('这次布置还没完成', 'Unfinished lights')}</DialogTitle>
            <DialogDescription>
              {ready
                ? t('要保存这次布置并退出装灯吗？', 'Save these lights before leaving?')
                : draft.issue ||
                  t('继续编辑即可保留当前挂点。', 'Keep editing to retain these points.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-1">
            <button type="button" className={action} onClick={dismiss}>
              {t('继续编辑', 'Keep editing')}
            </button>
            <button
              type="button"
              className={action + ' text-destructive'}
              onClick={() => exitLightDrawing(draft.nodeId ?? undefined)}
            >
              {t('放弃草稿', 'Discard')}
            </button>
            {ready && (
              <button
                type="button"
                className={primary}
                onClick={() => {
                  dismiss()
                  finishLightDrawing()
                }}
              >
                {t('完成并退出', 'Save and exit')}
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
