'use client'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { acceptsHead, cableSpec, jackets, type BulbHead } from './appearance'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { ModelThumbnail } from './model-preview'
import { useText } from './controls'
import { hasDrops } from './drop-path'
import { zoneAccepts } from './light-zones'
import { acceptsMount } from './mount-picker'
import { bulbLook } from './quick-layout'
import { isStringLight, type LightSettings } from './schema'
export { LightColors } from './light-colors'

export const products = [
  ['mini', 'strand', '裸灯头', 'Bare LED', 0.1],
  ['c6', 'strand', 'C6', 'C6', 0.15],
  ['c9', 'strand', 'C9', 'C9', 0.28],
  ['s14', 'strand', 'S14', 'S14', 0.38],
  ['c9', 'clip', '檐夹', 'Clips', 0.28],
  ['c9', 'stake', '地插', 'Stakes', 0.32],
  ['mini', 'curtain', '窗帘', 'Curtain', 0.15],
  ['mini', 'icicle', '冰条', 'Icicles', 0.15],
] as const
type Product = (typeof products)[number]

// A route crossing a door still protects the passage. Only a string mounted
// entirely on the selected door may offer a one-step swap across that door.
export function doorDropChoice(value: LightSettings, [, fixture]: Product) {
  return (
    isStringLight(value) &&
    value.quickMount === 'door' &&
    value.mode === 'path' &&
    value.skipDoorways !== false &&
    value.fixture !== fixture &&
    hasDrops({ fixture }) &&
    value.surfaceTargets.length === 1 &&
    value.anchors.length === value.points.length &&
    value.anchors.every((anchor) => anchor.nodeId === value.surfaceTargets[0])
  )
}

export function productPatch(
  value: LightSettings,
  product: Product,
  hangAtDoor = false,
): Partial<LightSettings> {
  const [head, fixture, , , spacing] = product
  const keepHead = hasDrops({ fixture }) && acceptsHead(value.bulbHead, fixture)
  const next = keepHead ? value.bulbHead : head
  const look = changeHead(value, next, fixture)
  const different = value.fixture !== fixture
  return {
    ...look,
    ...(!isStringLight(value) && { spacing, distribution: 'spacing' as const }),
    ...(different &&
      hasDrops({ fixture }) && {
        hemStyle: fixture === 'icicle' ? ('icicle' as const) : ('even' as const),
        ...(!hasDrops(value) && { dropLength: fixture === 'icicle' ? 0.58 : 1.5 }),
      }),
    ...(hangAtDoor && doorDropChoice(value, product) && { skipDoorways: false }),
  }
}
export function changeHead(
  value: LightSettings,
  head: BulbHead,
  fixture: LightSettings['fixture'],
): Partial<LightSettings> {
  const jacket = value.bulbHead === 's14' ? 'green' : value.jacket
  return {
    ...bulbLook(head, fixture === 'stake'),
    ...cableSpec(head, jacket),
    fixture,
    ...(head === value.bulbHead && { cableColor: value.cableColor }),
    ...(fixture === 'clip' && value.fixture !== 'clip' && { clipAngle: 180, angleJitter: 0 }),
  }
}

function acceptsProduct(value: LightSettings, fixture: LightSettings['fixture'], placed: boolean) {
  if (value.lightZone) return zoneAccepts(value.lightZone, fixture)
  if (value.foliage) return fixture === 'strand'
  if (!placed && !isStringLight(value)) return true
  if (value.canopy || value.mountsAtPoints || value.mode !== 'path') return fixture === 'strand'
  if (value.quickMount && (value.quickMount !== 'path' || value.fixture === 'stake'))
    return acceptsMount(value.quickMount, fixture)
  return fixture !== 'stake' || !value.anchors.length || value.fixture === 'stake'
}

type DeriveProduct = (n: LightSettings) => Partial<LightSettings>
type Props =
  | {
      placed?: boolean
      value: LightSettings
      change: (patch: Partial<LightSettings>) => void
    }
  | {
      rows: LightSettings[]
      changeEach: (derive: DeriveProduct) => void
    }

export function ProductGrid(props: Props) {
  const t = useText()
  const [pending, confirm] = useState<Product>()
  const batch = 'rows' in props
  const placed = batch || props.placed
  const rows = batch ? props.rows : [props.value]
  const value = rows[0]!
  const { bulbHead: head, fixture } = value
  const common = (f: LightSettings['fixture']) => rows.every((n) => n.fixture === f)
  const available = products.filter(([, f]) => rows.every((n) => acceptsProduct(n, f, !!placed)))
  const slots = available.filter(([, f], i) => f !== 'strand' || i === 0)
  const changeEach = (derive: DeriveProduct) => {
    if (batch) props.changeEach(derive)
    else props.change(derive(value))
  }
  function choose(product: Product, confirmed = false) {
    if (!confirmed && rows.some((n) => doorDropChoice(n, product))) {
      confirm(product)
      return
    }
    confirm(undefined)
    changeEach((n) => {
      if (n.fixture === product[1]) return {}
      const target =
        product[1] === 'strand'
          ? products.find((p) => p[1] === 'strand' && p[0] === n.bulbHead)!
          : product
      const patch = productPatch(n, target, confirmed)
      if (placed) {
        delete patch.spacing
        delete patch.distribution
      }
      return patch
    })
  }
  const uniformHead = rows.every((n) => n.bulbHead === head)
  const builtIn = rows.every((n) => !n.asset)
  const jacket = value.jacket ?? (head === 's14' ? 'black' : 'green')
  const style =
    'flex min-w-0 flex-1 items-center justify-center rounded-md px-1 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-violet-500/15 aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200'
  const heads = products.filter(
    ([h, f]) =>
      f === 'strand' &&
      rows.every((n) => acceptsHead(h, n.fixture) && !(batch && n.foliage && h === 's14')),
  )
  return (
    <section className="space-y-2.5 text-xs" data-strand-kit="">
      {slots.length > 1 && (
        <div className="flex gap-0.5 rounded-lg bg-secondary p-0.5">
          {slots.map((p) => {
            const [, f, zh, en] = p
            return (
              <button
                type="button"
                data-product={p[0] + f}
                key={f}
                aria-pressed={common(f)}
                className={style}
                onClick={() => {
                  if (!common(f)) choose(p)
                }}
              >
                {f === 'strand' ? t('单串', 'String') : t(zh, en)}
              </button>
            )
          })}
        </div>
      )}
      {pending && (
        <div className="flex items-center justify-between gap-1">
          {t('会覆盖门口', 'Covers doorway')}
          <button
            className={style}
            data-confirm-door-product={pending[0] + pending[1]}
            type="button"
            onClick={() => {
              choose(pending, true)
            }}
          >
            {t('挂在门口', 'Continue')}
          </button>
          <button type="button" className={style} onClick={() => confirm(undefined)}>
            {t('取消', 'Cancel')}
          </button>
        </div>
      )}
      <div className="flex items-stretch gap-1.5">
        {heads.map((p) => {
          const [h, , zh, en] = p
          const active = builtIn && uniformHead && head === h
          return (
            <button
              key={h}
              data-head={h}
              type="button"
              aria-label={t(zh, en)}
              aria-pressed={active}
              className="relative min-w-0 flex-1 overflow-hidden rounded-lg bg-secondary pb-1.5 text-xs outline-none hover:ring-1 hover:ring-violet-400 focus-visible:ring-2 aria-pressed:bg-violet-500/15 aria-pressed:ring-1 aria-pressed:ring-violet-400"
              onClick={() => {
                if (!active)
                  changeEach((n) =>
                    n.fixture === 'strand' && !placed
                      ? productPatch(n, p)
                      : !n.asset && n.bulbHead === h
                        ? {}
                        : changeHead(n, h, n.fixture),
                  )
              }}
            >
              <span className="mb-1 block h-14 bg-zinc-900">
                <ModelThumbnail head={h} label={zh} lens={value.lens} fixture={fixture} />
              </span>
              {t(zh, en)}
              {active && (
                <Check
                  size={14}
                  className="absolute right-1 top-1 rounded-full bg-violet-300 p-0.5 text-violet-950"
                />
              )}
            </button>
          )
        })}
      </div>
      {builtIn && (uniformHead || rows.every((n) => n.bulbHead !== 's14')) && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            {!uniformHead
              ? t('线色', 'Wire finish')
              : head === 's14'
                ? t('户外扁线', 'Outdoor cord')
                : head === 'c9'
                  ? t('双股绞线', 'Twisted pair')
                  : t('三股绞线', 'Twisted wire')}
          </span>
          {head === 's14' ? (
            t('黑色', 'Black')
          ) : (
            <ChoiceMenu
              aria-label={t('线色', 'Wire finish')}
              value={rows.every((n) => (n.jacket ?? 'green') === jacket) ? jacket : ''}
              className="w-28"
              onPick={(v) => changeEach((n) => cableSpec(n.bulbHead, v as keyof typeof jackets))}
            >
              {batch && (
                <Choice value="" disabled>
                  {t('混合', 'Mixed')}
                </Choice>
              )}
              {(['green', 'black', 'clear'] as const).map((key, i) => (
                <Choice value={key} key={key}>
                  <span className="flex items-center gap-2">
                    <span
                      className="size-3 rounded-full border border-foreground/20"
                      style={{ background: jackets[key] }}
                    />
                    {t(['墨绿', '黑色', '透明'][i]!, ['Green', 'Black', 'Clear'][i]!)}
                  </span>
                </Choice>
              ))}
            </ChoiceMenu>
          )}
        </div>
      )}
      {builtIn && uniformHead && head === 'c9' && (
        <div className="flex gap-1 rounded-lg bg-secondary p-0.5">
          {(['facet', 'frost', 'clear'] as const).map((lens, i) => (
            <button
              key={lens}
              type="button"
              className={style}
              aria-pressed={rows.every((n) => (n.lens ?? 'facet') === lens)}
              onClick={() => changeEach(() => ({ lens }))}
            >
              {t(['草莓壳', '雾面壳', '透明壳'][i]!, ['Faceted', 'Frosted', 'Clear'][i]!)}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
