'use client'
import { useScene } from '@pascal-app/core'
import { normalizeSceneLook } from '@pascal-app/viewer'
import { Choice, ChoiceMenu } from '@pascal-app/editor/ui/dropdown-menu'
import {
  FolderPlus,
  Layers,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Check,
  Pencil,
  Pause,
  Play,
  Focus,
} from 'lucide-react'
import { useState } from 'react'
import { useText } from './controls'
import { updateLights } from './commands'
import {
  channels,
  followGroup,
  follows,
  layerOf,
  layers,
  locked,
  lockLights,
  manageGroup,
  organize,
  selectedGroup,
  useLayerView,
  type Layer,
} from './light-layers'
import {
  beginGroupInstall,
  setDestination,
  related,
  selectGroup,
  selectLights,
  showLayers,
} from './layer-selection'
import { type StringLightNode as Light } from './schema'

export const chip =
  'inline-flex min-h-7 min-w-0 items-center justify-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs hover:bg-accent aria-pressed:bg-violet-500/20 aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200 disabled:opacity-40'
export const primary = chip + ' bg-violet-600 text-white hover:bg-violet-500'
export function useActiveGroup(rows: readonly Light[]) {
  const id = useLayerView((s) => s.group)
  return useScene((s) => selectedGroup(rows, id, layers(s.nodes)))
}
export function EyeButton({ rows }: { rows: readonly Light[] }) {
  const t = useText(),
    on = rows.some((l) => l.visible),
    Icon = on ? Eye : EyeOff
  return (
    <button
      type="button"
      className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-accent"
      aria-label={on ? t('隐藏灯串', 'Hide') : t('显示灯串', 'Show')}
      onClick={() =>
        updateLights(
          rows.map((l) => l.id),
          {},
          !on,
        )
      }
    >
      <Icon size={14} />
    </button>
  )
}
export function NewGroup({
  rows,
  rename,
  close,
  destination,
}: {
  destination?: boolean
  rows: readonly Light[]
  rename?: Layer
  close: () => void
}) {
  const t = useText()
  const groups = useScene((s) => layers(s.nodes).groups)
  const [name, setName] = useState(rename?.name ?? t('灯组 ', 'Group ') + (groups.length + 1))
  const submit = () => {
    if (!name.trim() || (!rename && rows.length && !rows.some((l) => !locked(l)))) return
    if (rename) manageGroup(rename.id, { name: name.trim() })
    else {
      const id = organize(rows, { name: name.trim() })
      if (id) {
        if (destination) setDestination(id)
        else {
          showLayers()
          selectGroup(id)
        }
      }
    }
    close()
  }
  return (
    <div
      className="space-y-2 rounded-lg border border-violet-400/60 bg-background p-2 text-xs"
      data-layer-form=""
    >
      <input
        autoFocus
        maxLength={48}
        aria-label={t('组名', 'Group name')}
        className="w-full rounded-md bg-secondary px-2 py-2 outline-violet-400"
        value={name}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Escape') close()
        }}
      />
      <div className="flex justify-end gap-2">
        <button type="button" className={chip} onClick={close}>
          {t('取消', 'Cancel')}
        </button>
        <button
          type="button"
          className={primary}
          disabled={!name.trim() || (!rename && !!rows.length && !rows.some((l) => !locked(l)))}
          onClick={submit}
        >
          <Check size={13} />
          {rename ? t('保存', 'Save') : t('创建分组', 'Create group')}
        </button>
      </div>
      {!rename && !!rows.length && (
        <div className="flex flex-wrap gap-1">
          {groups
            .filter((g) => !g.locked && !rows.every((l) => layerOf(l) === g))
            .map((g) => (
              <button
                key={g.id}
                type="button"
                className={chip + ' max-w-full'}
                onClick={() => {
                  organize(rows, { id: g.id })
                  selectGroup(g.id)
                  close()
                }}
              >
                <span className="truncate">
                  {t('加入 ', 'Join ')}
                  {g.name}
                </span>
              </button>
            ))}
          {rows.some((l) => layerOf(l)) && (
            <button
              type="button"
              className={chip}
              onClick={() => {
                organize(rows, {})
                selectLights(rows)
                close()
              }}
            >
              {t('移出分组', 'Remove from group')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
export function Destination() {
  const t = useText(),
    dest = useLayerView((s) => s.destination)
  const groups = useScene((s) => layers(s.nodes).groups)
  const [creating, setCreating] = useState(false)
  if (creating) return <NewGroup rows={[]} destination close={() => setCreating(false)} />
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span>{t('归入分组', 'Add to')}</span>
      <ChoiceMenu
        value={groups.some((g) => g.id === dest) ? dest : 'none'}
        aria-label={t('归入分组', 'Add to')}
        className="w-2/3"
        onPick={(id) =>
          id === 'create' ? setCreating(true) : setDestination(id === 'none' ? '' : String(id))
        }
      >
        <Choice value="none">{t('不分组', 'No group')}</Choice>
        {groups.map((g) => (
          <Choice key={g.id} value={g.id} disabled={g.locked}>
            {g.name}
          </Choice>
        ))}
        <Choice value="create">{t('＋ 新建组', '＋ New group')}</Choice>
      </ChoiceMenu>
    </div>
  )
}
export function LayerActions({ rows, emptyGroup }: { rows: readonly Light[]; emptyGroup?: Layer }) {
  const t = useText(),
    view = useLayerView(),
    active = useActiveGroup(rows)
  const g = emptyGroup ?? active,
    data = useScene((s) => layers(s.nodes))
  const [form, setForm] = useState<'group' | 'rename'>()
  const site = data.site
  const look = normalizeSceneLook(site?.metadata.sceneLook)
  const parent = rows.length === 1 && !g ? layerOf(rows[0]!, data) : undefined
  const n = rows.filter((l) => locked(l, data)).length
  const blocked = !!g?.locked || (!!rows.length && n === rows.length)
  const names = [t('配色', 'Color'), t('亮度', 'Brightness'), t('灯效', 'Effect')]
  const canUnlock = g || !rows.some((l) => layerOf(l, data)?.locked)
  const hosts = related(rows, 'host')
  return (
    <div className="space-y-2 text-xs" data-layer-actions="">
      <div className="flex items-center gap-1">
        {g ? (
          <>
            <strong className="min-w-0 flex-1 truncate" title={g.name}>
              {g.name}
            </strong>
            <button
              type="button"
              className={chip}
              disabled={g.locked}
              aria-label={t('重命名组', 'Rename group')}
              onClick={() => setForm('rename')}
            >
              <Pencil size={13} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className={chip + ' flex-1'} onClick={() => showLayers()}>
              <Layers size={14} />
              {t('图层', 'Layers')}
            </button>
            <button
              type="button"
              className={chip + ' flex-1'}
              aria-pressed={view.multi}
              onClick={() => useLayerView.setState({ multi: !view.multi })}
            >
              {t('多选', 'Multi')}
            </button>
            <button
              type="button"
              className={chip + ' flex-1'}
              disabled={blocked}
              onClick={() => setForm('group')}
            >
              <FolderPlus size={14} />
              {t('编组', 'Group')}
            </button>
          </>
        )}
        {!!rows.length && <EyeButton rows={rows} />}
        <button
          type="button"
          className={chip}
          disabled={!canUnlock}
          aria-label={blocked ? t('解锁调灯', 'Unlock lighting') : t('锁定调灯', 'Lock lighting')}
          title={t('锁定调灯', 'Lock lighting')}
          onClick={() =>
            g ? manageGroup(g.id, { locked: !g.locked }) : lockLights(rows, !blocked)
          }
        >
          {blocked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
      </div>
      {site && (look.palette !== 'original' || look.effect !== 'original') && (
        <div className="flex items-center justify-between gap-1 text-xs">
          <span>{t('全场设置正在覆盖灯串', 'Scene style overrides lights')}</span>
          <button
            type="button"
            className={chip}
            onClick={() => {
              const scene = useScene.getState()
              const target = scene.nodes[site.id]
              if (target?.type !== 'site' || scene.readOnly) return
              scene.updateNode(target.id, {
                metadata: {
                  ...target.metadata,
                  sceneLook: {
                    ...normalizeSceneLook(target.metadata.sceneLook),
                    palette: 'original',
                    effect: 'original',
                  },
                },
              })
            }}
          >
            {t('全场用各串设置', 'Use individual styles')}
          </button>
        </div>
      )}
      {form && (
        <NewGroup
          rows={rows}
          rename={form === 'rename' ? g : undefined}
          close={() => setForm(undefined)}
        />
      )}
      {parent && (
        <button
          type="button"
          className={chip + ' w-full text-violet-500'}
          onClick={() => selectGroup(parent.id)}
        >
          <span className="truncate">{parent.name}</span> →
        </button>
      )}
      {parent && (
        <div className="flex flex-wrap gap-1">
          {channels.map(
            (k, i) =>
              parent.links[k] && (
                <button
                  key={k}
                  type="button"
                  aria-pressed={follows(rows[0]!, k)}
                  className={chip + ' flex-1 whitespace-nowrap !px-1'}
                  onClick={() => followGroup(rows[0]!, k)}
                  disabled={blocked}
                >
                  {names[i]}
                  {follows(rows[0]!, k) ? t('跟随组', ' linked') : t('独立', ' solo')}
                </button>
              ),
          )}
        </div>
      )}
      {g ? (
        <div className="flex gap-1">
          <button
            type="button"
            className={primary + ' flex-1'}
            disabled={g.locked}
            onClick={() => beginGroupInstall(g.id)}
          >
            {t('组内装灯', 'Add lights')}
          </button>
          <button
            type="button"
            className={chip + ' flex-1'}
            disabled={g.locked}
            onClick={() => {
              manageGroup(g.id, 'dissolve')
              selectLights(rows)
            }}
          >
            {t('取消编组', 'Ungroup')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1">
          {(['head', 'host', 'all'] as const).map((kind, i) => (
            <button
              key={kind}
              type="button"
              className={chip}
              disabled={kind === 'host' && !hosts.length}
              onClick={() => selectLights(kind === 'host' ? hosts : related(rows, kind))}
            >
              {[t('同灯头', 'Same head'), t('同物品', 'On object'), t('全场', 'All')][i]}
            </button>
          ))}
        </div>
      )}
      {!!rows.length && (
        <div className="flex items-center justify-between gap-1 text-muted-foreground">
          <button
            type="button"
            className={chip}
            aria-pressed={!!view.solo}
            onClick={() =>
              useLayerView.setState({ solo: view.solo ? null : new Set(rows.map((l) => l.id)) })
            }
          >
            <Focus size={13} />
            {t('单独看', 'Solo')}
          </button>
          {n > 0 && (
            <span>
              {n} {t('串已锁定', 'locked')}
            </span>
          )}
          <button
            type="button"
            className={chip}
            onClick={() => useLayerView.setState({ paused: !view.paused })}
          >
            {view.paused ? <Play size={13} /> : <Pause size={13} />}
            {view.paused ? t('播放灯效', 'Play') : t('暂停灯效', 'Pause')}
          </button>
        </div>
      )}
    </div>
  )
}
