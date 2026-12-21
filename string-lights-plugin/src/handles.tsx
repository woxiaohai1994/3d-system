'use client'
import { bezierPoint, sceneRegistry, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import {
  type SelectionAffordanceProps,
  swallowNextClick,
  useEditor,
  useInteractionScope,
} from '@pascal-app/editor'
import { createSceneSurfaceQuery, projectSceneSurfacePoint } from '@pascal-app/editor/surfaces'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MoveVertical, Plus } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { type Group, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { pickViewFocus, useViewer } from '@pascal-app/viewer'
import { worldCable } from './mount-picker'
import { LineGrips } from './line-grips'
import { formAllowed } from './line-form'
import { dragLine } from './line-drag'
import { bindPath, canReshape, splitLine, type Patch } from './placed-edit'
import { updateLight } from './commands'
import { locked } from './light-layers'
import { useText } from './controls'
import { CanopyHandle, DropHandle, WindingHandles } from './drop-handle'
import { hasDrops } from './drop-path'
import {
  isBrokenSpan,
  editableHandle,
  linkedSag,
  pathHandles,
  reshapeKnot,
  sagAfterDrag,
  spanKind,
} from './light-path'
import { PathGuide } from './path-guide'
import {
  isGlassHit,
  lightPointerSurface,
  lightVerticalDragPoint,
  stakeGroundPoint,
} from './placement'
import { lightLayoutIssue } from './placement-check'
import { isStringLight, type LightSettings, type Vec3 } from './schema'
import { clearLightSnapFeedback, snapLightWorldPoint } from './snapping'
import { useLightDraft } from './store'
import { currentSupportPath, insertLightKnot } from './support-edit'
import { supportPan } from './support-pan'
import { useSupportSelection } from './support-selection'
import { moveLightSupport } from './surface-anchors'
import { lightSurfaceScope } from './surface-scope'
import { LightViewFocus } from './view-focus'

type DragKind = 'point' | 'height' | 'sag' | 'incoming' | 'outgoing'
export default function Handles({
  node: input,
  readOnly,
  interactionApi,
}: SelectionAffordanceProps) {
  useScene((s) => s.nodes)
  const candidate: unknown = input
  const { gl, camera } = useThree(),
    cleanup = useRef<(() => void) | null>(null)
  const group = useRef<Group>(null!)
  const active = useSupportSelection((s) => (s.nodeId === input.id ? s.index : null))
  const selected = active ?? 0
  // Remembered handles, including the last point selected on Finish, are idle.
  const [editingId, setEditingId] = useState<string | null>(null)
  const override = useLiveNodeOverrides((s) => s.overrides.get(input.id))
  const view = useEditor((s) => s.viewMode)
  const t = useText()
  const controls = useThree((s) => s.controls) as {
    enabled: boolean
    truck?: (x: number, y: number, smooth: boolean) => unknown
  } | null
  useEffect(
    () =>
      useSupportSelection.subscribe(({ nodeId, index, panel }) => {
        setEditingId(nodeId === input.id ? nodeId : null)
        if (
          !panel ||
          input.id !== nodeId ||
          view === '2d' ||
          !controls?.enabled ||
          !controls.truck ||
          !isStringLight(candidate)
        )
          return
        const object = sceneRegistry.nodes.get(input.id)
        const point = currentSupportPath(candidate).points[index]
        if (!object || !point) return
        const shift = supportPan(
          camera,
          object.localToWorld(new Vector3(...point)),
          gl.domElement.getBoundingClientRect(),
          panel,
        )
        if (shift) controls.truck(shift[0], shift[1], true)
      }),
    [camera, controls, candidate, gl, input.id, view],
  )
  useFrame(() => {
    const object = sceneRegistry.nodes.get(input.id)
    if (!object || !group.current) return
    object.updateWorldMatrix(true, false)
    group.current.matrix.copy(object.matrixWorld)
    const points = (override?.points ?? object.userData.lightSupportPoints) as Vec3[] | undefined
    if (points)
      for (const handle of group.current.children) {
        const index = handle.userData.supportIndex
        if (typeof index === 'number' && points[index]) handle.position.fromArray(points[index])
        const span = handle.userData.spanIndex
        if (typeof span === 'number' && isStringLight(candidate)) {
          const a = points[span],
            b = points[(span + 1) % points.length]
          if (a && b)
            handle.position.fromArray(
              bezierPoint(a, b, pathHandles({ ...candidate, ...override, points }, span), 0.5),
            )
        }
      }
    group.current.updateMatrixWorld(true)
  })
  useEffect(() => {
    if (input.id) return () => cleanup.current?.()
  }, [input.id])
  useEffect(() => {
    if (
      !isStringLight(candidate) ||
      readOnly ||
      view === '2d' ||
      locked(candidate) ||
      !canReshape(candidate)
    )
      return
    const canvas = gl.domElement,
      ray = new Raycaster()
    let last: PointerEvent | undefined
    const down = (e: PointerEvent) => {
      if (
        e.target !== canvas ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        cleanup.current ||
        (controls as { mouseButtons?: { left?: number } } | null)?.mouseButtons?.left ||
        useInteractionScope.getState().scope.kind !== 'idle' ||
        useEditor.getState().mode !== 'select' ||
        useViewer.getState().selection.selectedIds.length !== 1
      )
        return
      const object = sceneRegistry.nodes.get(candidate.id)
      if (!object) return
      const n = currentSupportPath(candidate)
      const rect = canvas.getBoundingClientRect()
      const mouse = new Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      )
      ray.setFromCamera(mouse, camera)
      const hit = pickViewFocus(camera, ray.ray, mouse, rect, worldCable(n, object.matrixWorld), 7)
      if (!hit) return
      e.preventDefault()
      e.stopImmediatePropagation()
      swallowNextClick(canvas)
      const row = {
        id: candidate.id,
        key: candidate.id,
        label: '',
        levelId: candidate.parentId!,
        settings: n,
      }
      if (
        last &&
        e.timeStamp - last.timeStamp < 360 &&
        Math.hypot(e.clientX - last.clientX, e.clientY - last.clientY) < 5
      ) {
        last = undefined
        try {
          updateLight(
            n.id,
            bindPath(row, splitLine(n, object.worldToLocal(hit)), object.matrixWorld),
          )
        } catch (err) {
          useLightDraft.setState({ error: String(err) })
        }
        return
      }
      last = e
      let patch: Patch | undefined
      let release: (() => void) | undefined
      cleanup.current = dragLine(
        e,
        camera,
        canvas,
        row,
        hit,
        null,
        (p) => {
          if (!release) {
            last = undefined
            release = interactionApi.beginInputDrag()
            useInteractionScope.getState().begin({
              kind: 'reshaping',
              nodeId: n.id,
              reshape: 'control-point',
              index: 0,
              driver: 'tool',
            })
          }
          patch = p
          useLiveNodeOverrides.getState().set(n.id, p)
        },
        (ok) => {
          cleanup.current = null
          if (!release) return
          try {
            if (ok && patch) updateLight(n.id, patch)
          } catch (err) {
            useLightDraft.setState({ error: String(err) })
          } finally {
            useLiveNodeOverrides.getState().clear(n.id)
            release()
            useInteractionScope.getState().endIf((s) => s.kind === 'reshaping' && s.nodeId === n.id)
          }
        },
      )
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [candidate, readOnly, view, camera, gl, interactionApi, controls])
  if (
    !isStringLight(candidate) ||
    locked(candidate) ||
    readOnly ||
    candidate.mode !== 'path' ||
    candidate.foliage ||
    view === '2d'
  )
    return null
  const node = candidate
  const current = { ...currentSupportPath(node), ...override } as typeof node
  if (current.winding)
    return (
      <group ref={group} matrixAutoUpdate={false}>
        <WindingHandles value={current} />
      </group>
    )
  const gripMatrix =
    current.points.length === 2 &&
    !current.closed &&
    current.lineForm &&
    formAllowed(current) &&
    canReshape(current) &&
    sceneRegistry.nodes.get(current.id)?.matrixWorld
  const shown = (override?.points as Vec3[] | undefined) ?? current.points
  // A surveyed strand or spiral may have hundreds of sampled vertices.
  // Keep the ends and the inspector's current support reachable on dense runs.
  const dense = shown.length > 10
  const begin = (e: ReactPointerEvent<HTMLButtonElement>, index: number, kind: DragKind) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    swallowNextClick()
    cleanup.current?.()
    if (kind !== 'sag') useSupportSelection.getState().select(node.id, index)
    const object = sceneRegistry.nodes.get(node.id)
    if (!object) return
    object.updateWorldMatrix(true, false)
    const baseline = currentSupportPath(node)
    const tangent = kind === 'incoming' || kind === 'outgoing'
    const stake = node.fixture === 'stake'
    const repairing = kind === 'point' && baseline.missingSupports?.includes(index)
    const heightOnly =
      !repairing &&
      !stake &&
      (kind === 'height' || kind === 'sag' || (kind === 'point' && e.shiftKey))
    const localAnchor = new Vector3(...baseline.points[index]!)
    if (kind === 'sag') {
      localAnchor.fromArray(
        bezierPoint(
          baseline.points[index]!,
          baseline.points[(index + 1) % baseline.points.length]!,
          pathHandles(baseline, index),
          0.5,
        ),
      )
    } else if (tangent) {
      const offset = editableHandle(baseline, index, kind)
      if (!offset) return
      localAnchor.add(new Vector3(...offset))
    }
    const anchor = object.localToWorld(localAnchor.clone())
    const bound = baseline.anchors.find((a) => a.index === index)
    const target = bound ? sceneRegistry.nodes.get(bound.nodeId) : undefined
    const planeNormal =
      target && bound && useScene.getState().nodes[bound.nodeId as never]?.type === 'wall'
        ? new Vector3(0, 0, 1).transformDirection(target.matrixWorld)
        : camera.getWorldDirection(new Vector3())
    const plane = new Plane().setFromNormalAndCoplanarPoint(
      tangent && !stake ? planeNormal : new Vector3(0, 1, 0),
      anchor,
    )
    const ray = new Raycaster()
    // Use pointer movement relative to the actual projected knot. The
    // label may have moved to avoid a neighbour or been grabbed at its edge.
    const projected = anchor.clone().project(camera)
    const pointer = new Vector2(projected.x, projected.y)
    ray.setFromCamera(pointer, camera)
    const startRay = ray.ray.clone()
    const startX = e.clientX,
      startY = e.clientY,
      pointerId = e.pointerId
    const depth = Math.abs(anchor.clone().applyMatrix4(camera.matrixWorldInverse).z)
    const unitsPerPixel =
      (2 * ('isPerspectiveCamera' in camera ? depth : 1)) /
      (gl.domElement.clientHeight * camera.projectionMatrix.elements[5]!)
    const release = interactionApi.beginInputDrag()
    useInteractionScope.getState().begin({
      kind: 'reshaping',
      nodeId: node.id,
      reshape: 'control-point',
      index,
      driver: 'tool',
    })
    let patch: Partial<LightSettings> = {},
      moved = false
    const end = (commit: boolean) => {
      if (commit) swallowNextClick()
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      try {
        if (commit && moved) updateLight(node.id, patch)
        useLightDraft.setState({ error: '' })
      } catch (error) {
        useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
      } finally {
        clearLightSnapFeedback()
        useLiveNodeOverrides.getState().clear(node.id)
        release()
        useInteractionScope.getState().endIf((s) => s.kind === 'reshaping' && s.nodeId === node.id)
        cleanup.current = null
      }
    }
    const move = (event: PointerEvent) => {
      if (
        event.pointerId !== pointerId ||
        (!moved && Math.hypot(event.clientX - startX, event.clientY - startY) < 3)
      )
        return
      const rect = gl.domElement.getBoundingClientRect()
      pointer.set(
        projected.x + (2 * (event.clientX - startX)) / rect.width,
        projected.y - (2 * (event.clientY - startY)) / rect.height,
      )
      ray.setFromCamera(pointer, camera)
      let hit =
        !tangent &&
        !heightOnly &&
        (stake || repairing || (node.surfaceSnap !== false && !event.altKey))
          ? lightPointerSurface(
              pointer,
              camera,
              { width: gl.domElement.clientWidth, height: gl.domElement.clientHeight },
              createSceneSurfaceQuery(
                lightSurfaceScope(stake || repairing ? { ...node, surfaceTargets: [] } : node),
              ),
            )
          : null
      if (repairing && !stake && !hit) {
        moved = false
        useLiveNodeOverrides.getState().clear(node.id)
        useLightDraft.setState({
          error: t('请把橙色挂点拖到可安装的表面。', 'Drag the orange support onto a surface.'),
        })
        return
      }
      if (!stake && !tangent && !heightOnly && !hit && node.surfaceSnap !== false && !event.altKey)
        return
      if (stake && !tangent && hit && hit.normal[1] < 0.6) return
      const world =
        stake && !tangent
          ? hit
            ? new Vector3(...hit.point)
            : stakeGroundPoint(node.parentId, ray.ray)
          : heightOnly
            ? lightVerticalDragPoint(
                anchor,
                startRay,
                ray.ray,
                camera.getWorldDirection(new Vector3()),
                (startY - event.clientY) * unitsPerPixel,
              )
            : hit
              ? new Vector3(...hit.point)
              : ray.ray.intersectPlane(plane, new Vector3())
      if (!world) return
      if (tangent) {
        const offset = object
          .worldToLocal(world.clone())
          .sub(new Vector3(...baseline.points[index]!))
          .toArray()
        patch = reshapeKnot(baseline, index, { side: kind, offset, independent: event.altKey })
      } else if (kind === 'sag') {
        const local = object.worldToLocal(world.clone())
        patch = linkedSag(baseline, sagAfterDrag(baseline, index, local.y - localAnchor.y))
      } else {
        if (heightOnly && bound && !event.altKey) {
          hit = projectSceneSurfacePoint(world.toArray(), Math.max(0.18, node.bulbSize * 3), {
            targetIds: [bound.nodeId],
            excludeIds: [node.id],
          })
          if (!hit || hit.targetId !== bound.nodeId) return
        }
        if (isGlassHit(hit)) {
          moved = false
          useLiveNodeOverrides.getState().clear(node.id)
          useLightDraft.setState({
            error: t(
              '这里是玻璃，请点门窗边框或选择自动沿边。',
              'Choose a door or window frame, or follow its outline.',
            ),
          })
          return
        }
        const snapped =
          stake || heightOnly
            ? { point: world, surface: hit }
            : snapLightWorldPoint(world, {
                view: '3d',
                levelId: node.parentId,
                excludeId: node.id,
                surface: hit,
                bypass: event.altKey,
                referencePoints: baseline.points
                  .filter((_, i) => i !== index)
                  .map((p) => object.localToWorld(new Vector3(...p)).toArray() as Vec3),
              })
        if (stake && !heightOnly && snapped.surface)
          snapped.point.addScaledVector(new Vector3(...snapped.surface.normal), 0.014)
        patch = moveLightSupport(
          baseline,
          object,
          index,
          snapped.point,
          (id) => sceneRegistry.nodes.get(id),
          snapped.surface?.targetId,
          snapped.surface?.normal as Vec3 | undefined,
        )
      }
      moved = true
      try {
        useLightDraft.setState({ error: lightLayoutIssue({ ...baseline, ...patch }) })
      } catch (error) {
        useLightDraft.setState({ error: String(error) })
      }
      useLiveNodeOverrides.getState().set(node.id, patch)
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId === pointerId) end(true)
    }
    const cancel = () => end(false)
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation()
        end(false)
      }
    }
    cleanup.current = cancel
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
  }
  return (
    <group ref={group} matrixAutoUpdate={false}>
      {editingId === node.id && active !== null && shown[active] && (
        <LightViewFocus
          levelId={node.parentId}
          readPoint={(out) =>
            group.current?.children
              .find((child) => child.userData.supportIndex === active)
              ?.getWorldPosition(out)
          }
        />
      )}
      {gripMatrix && <LineGrips value={current} savedId={current.id} matrix={gripMatrix} />}
      {current.canopy && <CanopyHandle value={current} />}
      {hasDrops(current) && <DropHandle value={current} />}
      {!dense && <PathGuide value={current} selected={selected} />}
      {Array.from(shown.entries(), ([index, point]) =>
        dense &&
        index !== current.missingSupports?.[0] &&
        index !== 0 &&
        index !== shown.length - 1 &&
        index !== selected ? null : (
          <group key={`point-${index}`} position={point} userData={{ supportIndex: index }}>
            <Html center style={{ pointerEvents: 'none' }} zIndexRange={[40, 30]}>
              <div className="relative flex items-center">
                <button
                  type="button"
                  onClick={(e) => e.stopPropagation()}
                  data-scene-handle="0"
                  data-light-support={index + 1}
                  aria-label={t(
                    `挂点 ${index + 1}：拖动调整位置`,
                    `Support ${index + 1}: drag to move`,
                  )}
                  data-light-missing={current.missingSupports?.includes(index) || undefined}
                  title={
                    current.missingSupports?.includes(index)
                      ? t('拖到新表面重挂', 'Drag to reattach')
                      : node.fixture === 'stake'
                        ? t('沿地面拖动', 'Drag along ground')
                        : t('拖动换位置 · Shift 仅调高度', 'Drag to move · Shift for height only')
                  }
                  onPointerDown={(e) => begin(e, index, 'point')}
                  className={`pointer-events-auto relative flex h-6 w-6 touch-none items-center justify-center rounded-full border-2 border-background text-xs font-semibold shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${current.missingSupports?.includes(index) ? 'bg-orange-500 text-black ring-2 ring-orange-200' : selected === index ? 'bg-primary text-primary-foreground' : 'bg-foreground text-background'}`}
                >
                  {index + 1}
                </button>
                {selected === index &&
                  !current.missingSupports?.includes(index) &&
                  node.fixture !== 'stake' && (
                    <button
                      type="button"
                      onClick={(e) => e.stopPropagation()}
                      data-scene-handle="2"
                      data-light-height={index + 1}
                      aria-label={t(
                        `挂点 ${index + 1}：仅调整高度`,
                        `Support ${index + 1}: height only`,
                      )}
                      title={t('上下拖动，仅调整高度', 'Drag vertically to change height')}
                      onPointerDown={(e) => begin(e, index, 'height')}
                      className="pointer-events-auto absolute left-8 flex h-8 w-8 touch-none items-center justify-center rounded-md border border-border bg-background text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MoveVertical size={16} />
                    </button>
                  )}
              </div>
            </Html>
          </group>
        ),
      )}
      {shown[selected] &&
        (['incoming', 'outgoing'] as const).map((side) => {
          const v = editableHandle(current, selected, side)
          if (!v || Math.hypot(...v) < 0.001) return null
          return (
            <Html
              key={side}
              style={{ pointerEvents: 'none' }}
              center
              position={new Vector3(...shown[selected]!).add(new Vector3(...v))}
              zIndexRange={[48, 45]}
            >
              <button
                type="button"
                aria-label={side === 'incoming' ? t('入切线', 'Incoming') : t('出切线', 'Outgoing')}
                data-scene-handle="1"
                data-tangent={side}
                className="pointer-events-auto relative flex size-6 cursor-crosshair items-center justify-center rounded-full border-2 border-white bg-amber-500 text-xs text-black shadow-md"
                onPointerDown={(e) => begin(e, selected, side)}
              >
                {side === 'incoming' ? '−' : '+'}
              </button>
            </Html>
          )
        })}
      {Array.from(shown.slice(0, current.closed ? undefined : -1).entries(), ([index, a]) => {
        if (
          current.canopy ||
          (gripMatrix && current.lineForm?.kind !== 'straight') ||
          isBrokenSpan(current, index)
        )
          return null
        if (dense && index !== Math.min(selected, shown.length - 2)) return null
        const b = shown[(index + 1) % shown.length]!
        const mid = bezierPoint(a, b, pathHandles(current, index), 0.5)
        if (spanKind(current, index) !== 'sag') {
          if (
            (current.quickMount && current.quickMount !== 'path') ||
            index !== Math.min(selected, shown.length - 2)
          )
            return null
          return (
            <Html
              key={'add' + index}
              center
              position={mid}
              style={{ pointerEvents: 'none' }}
              zIndexRange={[38, 28]}
            >
              <button
                type="button"
                data-scene-handle="3"
                aria-label={t('在线上加点', 'Insert point')}
                className="pointer-events-auto relative flex size-6 items-center justify-center rounded-full border bg-background text-foreground"
                onClick={(e) => {
                  e.stopPropagation()
                  try {
                    updateLight(node.id, insertLightKnot(current, index))
                    useSupportSelection.getState().select(node.id, index + 1)
                  } catch (err) {
                    useLightDraft.setState({ error: String(err) })
                  }
                }}
              >
                <Plus size={15} />
              </button>
            </Html>
          )
        }
        return (
          <group key={'sag-' + index} position={mid} userData={{ spanIndex: index }}>
            <Html center style={{ pointerEvents: 'none' }} zIndexRange={[39, 29]}>
              <button
                type="button"
                data-scene-handle="1"
                data-light-sag={index + 1}
                aria-label={t(
                  `第 ${index + 1} 段：拖动调整全部下垂`,
                  `Span ${index + 1}: adjust all spans`,
                )}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => begin(e, index, 'sag')}
                className="pointer-events-auto relative top-5 flex h-7 touch-none items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2 text-xs text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MoveVertical size={13} />
                {t('整串', 'Sag')}
              </button>
            </Html>
          </group>
        )
      })}
    </group>
  )
}
