'use client'
import {
  type AnyNodeId,
  emitter,
  type GridEvent,
  isSoilCover,
  type NodeEvent,
  resolveLevelId,
  sceneRegistry,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import {
  markToolCancelConsumed,
  swallowNextClick,
  useEditor,
  useInteractionScope,
  usePlacementPreview,
} from '@pascal-app/editor'
import {
  createSceneSurfaceQuery,
  nearestSurfaceEdges,
  projectSceneSurfacePoint,
} from '@pascal-app/editor/surfaces'
import {
  type ModelSurfaceHit,
  createSurfaceQuery,
  pickViewFocus,
  isViewFocusBlocker,
  useViewer,
} from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Euler, Matrix4, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { captureLightClick } from './light-click'
import { startBushBrush } from './bush-brush'
import { neededSupports, supportEdge } from './canopy'
import { type BandDrag, ColumnBand } from './column-band'
import {
  appendLightPoint,
  canAppendLightPoint,
  draftPath,
  draftTangent,
  endLightPath,
} from './drafting'
import { DrawingFeedback } from './drawing-feedback'
import {
  exitLightDrawing,
  finishLightDrawing,
  placeLightLine,
  undoPlacedLine,
  undoDrawingPoint,
} from './drawing-session'
import { CanopyHandle, DropHandle, WindingHandles } from './drop-handle'
import { hasDrops } from './drop-path'
import { floorplanLightSurface } from './floorplan'
import { fitVisibleInstallation, frameInstallation, setInstallCamera } from './install-view'
import { GuideStroke } from './mount-feedback'
import { bends, createContourQuery, snapContour, type Contour } from './contour'
import { worldCable } from './mount-picker'
import { PathGuide } from './path-guide'
import {
  isGlassHit,
  lightHeightPlanePoint,
  lightPointerSurface,
  nearestVisibleFrame,
  stakeGroundPoint,
} from './placement'
import { lightLayoutIssue, surfaceOffset } from './placement-check'
import { LineGrips } from './line-grips'
import { formAllowed } from './line-form'
import { FrameEndpoints } from './frame-endpoints'
import { RailGrip, FrameGrip } from './rail-grip'
import { RimGrip } from './rim-controls'
import { LightVisual } from './renderer'
import { LIGHT_KIND, MAX_SUPPORTS, StringLightNode, type Vec3 } from './schema'
import { clearLightSnapFeedback, snapLightWorldPoint } from './snapping'
import { useLayerView } from './light-layers'
import { undoLineEdit, selectLine } from './placed-edit'
import { followsFace, allowDraftExit, setDraft, useLightDraft } from './store'
import { lightSurfaceScope } from './surface-scope'
import { InstallViewport } from './install-viewport'
import { pickRow } from './repeated-surface'
import { createFaceFollower, edgeAt, faceLine, type FaceOutline } from './face-outline'
import {
  chooseFace,
  choosePart,
  installationRows,
  isReviewing,
  ALL_LINES,
  placedRows,
} from './install-plan'
import { anchoredPath } from './model-parts'
import { LightViewFocus } from './view-focus'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export default function LightTool() {
  const levelId = useViewer((s) => s.selection.levelId),
    draft = useLightDraft()
  // Use stable identities so changing a draft palette does not replace its meshes.
  const [previewIds] = useState(
    () =>
      [
        StringLightNode.shape.id.parse(undefined),
        StringLightNode.shape.id.parse(undefined),
      ] as const,
  )
  const rows = installationRows(
    draft,
    useScene((s) => s.nodes),
  )
  const band = useRef<BandDrag | null>(null)
  const [hoveredFace, setHoveredFace] = useState<FaceOutline>()
  const [picked, setPicked] = useState<{ id: string; point: Vec3 } | null>(null)
  const [cursor, setCursor] = useState<{
    p: Vec3
    anchors: typeof draft.anchors
    contour?: Contour
    turns: Vec3[]
  } | null>(null)
  const { camera, gl, size } = useThree()
  const previousSize = useRef(size)
  useEffect(() => {
    const previous = previousSize.current
    previousSize.current = size
    if (previous.width === size.width && previous.height === size.height) return
    const timer = window.setTimeout(() => fitVisibleInstallation(size.width), 150)
    return () => window.clearTimeout(timer)
  }, [size])
  const controls = useThree((s) => s.controls) as {
    enabled: boolean
    mouseButtons?: { left: number }
    getTarget?: (out: Vector3, end?: boolean) => Vector3
  } | null
  useEffect(() => {
    if (!levelId) return
    const read = useLightDraft.getState,
      write = useLightDraft.setState
    const canvas = gl.domElement,
      ray = new Raycaster()
    setInstallCamera(camera, controls, gl.domElement.clientWidth)
    useInteractionScope.getState().begin({ kind: 'drafting', tool: LIGHT_KIND })
    const complete = () => {
      clearLightSnapFeedback()
      finishLightDrawing()
      setCursor(null)
    }
    let release: (() => void) | undefined
    const finishClick = (press?: PointerEvent, close?: () => void) => {
      const finish = () => {
        close?.()
        if (close && !['segment', 'line'].includes(read().install?.manual ?? '')) {
          complete()
        } else {
          clearLightSnapFeedback()
          placeLightLine()
          setCursor(null)
        }
      }
      if (!press) return finish()
      const { points, automatic } = read()
      release = captureLightClick(canvas, press.pointerId, (accepted) => {
        release = undefined
        const now = read()
        if (accepted && !now.confirmExit && now.points === points && now.automatic === automatic)
          finish()
      })
    }
    const cancel = () => {
      markToolCancelConsumed()
      if (allowDraftExit()) exitLightDrawing(read().nodeId ?? undefined)
    }
    write({ finish: complete, cancel })
    const invalid = (issue: string) => {
      clearLightSnapFeedback()
      write({ feedback: null, issue })
      setCursor(null)
      return null
    }
    const cast = (e: Pick<PointerEvent, 'clientX' | 'clientY'>) => {
      const rect = canvas.getBoundingClientRect()
      const mouse = new Vector2(
        ((e.clientX - rect.left) * 2) / rect.width - 1,
        1 - ((e.clientY - rect.top) * 2) / rect.height,
      )
      ray.setFromCamera(mouse, camera)
      return { rect, mouse }
    }
    const surface = createSurfaceQuery()
    const follow = createFaceFollower()
    const locateFace = (e: PointerEvent, commit: boolean) => {
      const { install, automatic, confirmExit, showOriginal, settings } = read()
      if (
        !automatic ||
        !install?.parts ||
        install.manual ||
        install.part ||
        confirmExit ||
        showOriginal
      )
        return
      if (
        isReviewing(install, useLayerView.getState().review) ||
        (!commit && useLayerView.getState().hoverLine !== -1)
      )
        return
      if (install.editingLine) {
        if (commit && read().points.length >= 2) finishClick(e)
        return
      }
      const root = sceneRegistry.nodes.get(automatic)
      if (!root) return
      const { rect, mouse } = cast(e)
      try {
        const hit = surface(ray.ray, [{ id: automatic, object: root }], {
          batch: true,
          accept: (o) => !o.userData.isCollider && !o.userData.isPickProxy,
        })
        const row =
          !install.localOnly && install.rows?.length
            ? pickRow(install.rows, ray.ray, hit?.distance)
            : undefined
        const face =
          row ??
          (hit &&
            hit.faceIndex != null &&
            (settings.closed
              ? follow(hit, ray.ray, 'outline')
              : follow(hit, ray.ray, (outline) => {
                  // Near an edge only the direction follows it. The line still
                  // goes through the actual cursor, even on a very narrow face.
                  const ring = [...outline.corners, outline.corners[0]!]
                  const point = pickViewFocus(camera, ray.ray, mouse, rect, [ring], 4)
                  if (point) return edgeAt(outline.corners, point).index
                })))
        // Hover only paints the boundary. Finish must still use the last
        // confirmed perimeter when the pointer crosses another surface.
        if (settings.closed && !commit) {
          setHoveredFace(face || undefined)
          return
        }
        if (!face) {
          if (
            !commit &&
            !settings.closed &&
            !install.face?.stations &&
            !formAllowed(settings) &&
            read().points.length
          ) {
            write({ points: [], anchors: [], issue: '', feedback: null })
          }
          // Curved and scanned meshes may not have a planar boundary.
          // Reuse the hit on the locked host as the first support.
          if (hit && commit && !settings.closed) {
            choosePart(undefined, false, 'segment')
            const start = resolve(e, undefined, true, hit)
            if (start) place(start)
            else choosePart()
            return
          }
          if (commit)
            write({ error: hit ? '这里没有连续平面，可沿表面画线。' : '请点击当前物品的表面。' })
          return
        }
        chooseFace(face, settings.closed)
        if (commit && !settings.closed) finishClick(e)
      } catch (error) {
        write({ error: message(error) })
      }
    }
    const findContour = createContourQuery()
    const frame = (mountLevel = levelId) => {
      const parent = sceneRegistry.nodes.get(mountLevel)
      parent?.updateWorldMatrix(true, false)
      const m = parent?.matrixWorld.clone() ?? new Matrix4()
      const s = read().settings
      return m
        .multiply(new Matrix4().makeTranslation(...s.position))
        .multiply(new Matrix4().makeRotationFromEuler(new Euler(...s.rotation)))
    }
    const resolve = (
      e: Pick<PointerEvent, 'clientX' | 'clientY' | 'altKey'>,
      plan?: Vec3,
      commit = false,
      chosen?: ModelSurfaceHit,
    ) => {
      const state = read(),
        settings = state.settings
      let mountLevel = levelId,
        matrix = frame(),
        inverse = matrix.clone().invert()
      const free =
        !state.install?.manual &&
        !state.contour &&
        settings.fixture !== 'stake' &&
        !settings.canopy &&
        (settings.surfaceSnap === false || e.altKey)
      let contour: Contour | undefined
      let hit: ModelSurfaceHit | null = null,
        point: Vector3 | null = null
      if (chosen) hit = chosen
      else if (plan) {
        point = new Vector3(...plan)
          .applyMatrix4(inverse)
          .setY(state.elevation)
          .applyMatrix4(matrix)
        if (!free) {
          const scope = lightSurfaceScope(settings, levelId)
          hit =
            settings.fixture === 'stake'
              ? projectSceneSurfacePoint(point.toArray(), 0.22, scope)
              : floorplanLightSurface(point.toArray(), 0.22, scope)
        }
      } else {
        const { rect, mouse } = cast(e)
        if (state.contour && state.points.length && !free) {
          contour = state.contour
          hit = snapContour(contour, camera, ray.ray, mouse, rect, true)
          if (!hit) return invalid(commit ? '请沿高亮轮廓落点，或解除轮廓。' : '')
        } else if (free) point = lightHeightPlanePoint(ray.ray, matrix, state.elevation)
        else {
          const query = createSceneSurfaceQuery({
            ...lightSurfaceScope(settings),
            accept: (object) => !isViewFocusBlocker(object, camera),
          })
          hit = lightPointerSurface(mouse, camera, rect, query)
          if (
            hit &&
            !isGlassHit(hit) &&
            settings.surfaceTargets.length &&
            !settings.surfaceTargets.includes(hit.targetId)
          )
            return invalid('未指向选定表面，可解除限定后继续。')
        }
      }
      const nodes = useScene.getState().nodes
      if (settings.fixture === 'stake' && hit && isSoilCover(nodes[hit.targetId as AnyNodeId]))
        hit = null
      const host = hit ? nodes[hit.targetId as AnyNodeId] : null
      if (host && !plan) {
        const owner = nodes[resolveLevelId(host, nodes) as AnyNodeId]
        if (owner?.type === 'level' && owner.id !== levelId) {
          if (state.points.length || state.nodeId || settings.canopy)
            return invalid('这个目标在另一楼层，请在当前楼层继续放点。')
          mountLevel = owner.id
          matrix = frame(mountLevel)
          inverse = matrix.clone().invert()
        }
      }
      if (state.install?.manual && (!hit || hit.targetId !== state.install.selected[0]))
        return invalid('请点选当前物品的表面。')
      if (
        hit &&
        !plan &&
        !free &&
        !settings.canopy &&
        !state.points.length &&
        state.install?.manual !== 'rectangle' &&
        state.install?.manual !== 'segment' &&
        settings.fixture !== 'stake'
      ) {
        const candidate = findContour(hit, mountLevel, settings, !!state.install?.manual)
        if (candidate) {
          const { mouse, rect } = cast(e)
          const snapped = snapContour(candidate, camera, ray.ray, mouse, rect, false)
          if (snapped) {
            hit = snapped
            contour = candidate
          }
        }
      }
      const ground = settings.fixture === 'stake' && !hit && !free
      if (ground) {
        point = stakeGroundPoint(levelId, ray.ray, plan)
        if (!point) return invalid('请在室外场地边界内选择地面。')
      }
      if (!free && !ground && !hit) return invalid('未点到物品，可选「指定高度」直接画。')
      if (hit && host) {
        if (!contour && isGlassHit(hit)) {
          if (commit && (host.type === 'window' || host.type === 'door')) {
            const pane = hit
            const find = () =>
              nearestVisibleFrame(
                pane,
                levelId,
                host.frameThickness,
                host.frameDepth,
                Math.hypot(host.width, host.height, host.frameDepth),
                plan ? undefined : camera,
              )
            const target = find()
            if (target) {
              write({
                frameOffer: {
                  point: target.point,
                  glass: pane.point,
                  door: host.type === 'door',
                  accept: () => {
                    write({ frameOffer: undefined })
                    if (useScene.getState().nodes[host.id] !== host) {
                      invalid('门窗已变化，请重新点选。')
                      return
                    }
                    const next = find()
                    if (!next) {
                      invalid('这里看不到边框，请转动视角后重试。')
                      return
                    }
                    const picked = resolve(e, plan, false, next)
                    if (picked)
                      try {
                        place(picked)
                      } catch (error) {
                        invalid(message(error))
                      }
                  },
                },
              })
              return invalid('这里是玻璃，已标出附近的边框。')
            }
          }
          return invalid('这里是玻璃，请点门窗边框或选择装灯。')
        }
        if (!plan) {
          const previous = state.anchors.find((a) => a.index === state.points.length - 1)
          const wall = previous ? nodes[previous.nodeId as AnyNodeId] : null
          const object = wall ? sceneRegistry.nodes.get(wall.id) : null
          if (wall?.type === 'wall' && object && wall.id !== host.id && host.parentId !== wall.id) {
            const localRay = ray.ray.clone().applyMatrix4(object.matrixWorld.clone().invert())
            for (const id of wall.children) {
              const opening = nodes[id as AnyNodeId]
              if (opening?.type !== 'window') continue
              const crossing = localRay.intersectPlane(
                new Plane(new Vector3(0, 0, 1), 0),
                new Vector3(),
              )
              if (
                crossing &&
                Math.abs(crossing.x - opening.position[0]) < opening.width / 2 &&
                Math.abs(crossing.y - opening.position[1]) < opening.height / 2 &&
                object.localToWorld(crossing).distanceTo(ray.ray.origin) < hit.distance
              )
                return invalid('窗洞后方是另一面墙，请点窗框或移回墙面。')
            }
          }
        }
        point = new Vector3(...hit.point)
      }
      if (!point) return invalid('请稍微俯视场景，或直接点击物体表面。')
      const edge = !!contour
      const snapped = ground
        ? { point, surface: null }
        : snapLightWorldPoint(point, {
            view: plan ? '2d' : '3d',
            levelId: mountLevel,
            excludeId: state.nodeId,
            surface: hit,
            bypass: edge || e.altKey || !!chosen || !!state.install?.manual,
            referencePoints: state.points.map((p) =>
              new Vector3(...p).applyMatrix4(matrix).toArray(),
            ),
          })
      hit = snapped.surface
      const world = snapped.point,
        normal = hit ? new Vector3(...hit.normal) : new Vector3(0, 1, 0)
      if (hit && settings.fixture === 'stake') {
        if (normal.y < 0.6) return invalid('请选择朝上的表面。')
        world.addScaledVector(normal, 0.014)
      }
      const p = world.clone().applyMatrix4(inverse)
      if (!hit && !ground) p.y = state.elevation
      const local = p.toArray()
      const anchors = [...state.anchors]
      const turns: Vec3[] = []
      if (contour && state.points.length) {
        const prev = new Vector3(...state.points.at(-1)!).applyMatrix4(matrix)
        const corners = bends(contour.line, prev, world)
        if (anchors.length + corners.length >= MAX_SUPPORTS) return invalid('请缩短本次轮廓范围。')
        const obj = sceneRegistry.nodes.get(contour.hit.targetId)!
        for (const corner of corners) {
          const ref = corner.clone().applyMatrix4(inverse).toArray()
          anchors.push({
            index: state.points.length + turns.length,
            nodeId: contour.hit.targetId,
            localPosition: obj.worldToLocal(corner).toArray(),
            normal: normal.clone().transformDirection(inverse).toArray(),
            referencePosition: ref,
          })
          turns.push(ref)
        }
      }
      const object = hit ? sceneRegistry.nodes.get(hit.targetId) : null
      if (hit && object && host?.type !== 'site') {
        const parent = sceneRegistry.nodes.get(mountLevel)
        anchors.push({
          index: state.points.length + turns.length,
          nodeId: hit.targetId,
          localPosition: object.worldToLocal(world.clone()).toArray(),
          normal: normal.clone().transformDirection(inverse).toArray(),
          referencePosition: (parent ? parent.worldToLocal(world.clone()) : world).toArray(),
        })
      }
      if (commit && mountLevel !== levelId) {
        const owner = nodes[mountLevel as AnyNodeId]
        const building = owner?.parentId && nodes[owner.parentId as AnyNodeId]
        if (owner?.type !== 'level' || !building || building.type !== 'building')
          return invalid('找不到所选楼层。')
        useViewer
          .getState()
          .setSelection({ buildingId: building.id, levelId: owner.id, selectedIds: [] })
      }
      write({
        issue: '',
        error: '',
        feedback: {
          edge,
          point: world.toArray(),
          height: p.y,
          targetId: hit?.targetId ?? (ground ? (useScene.getState().rootNodeIds[0] ?? null) : null),
        },
      })
      return { p: local, world, anchors, hit, normal, contour, turns } as const
    }
    const place = (r: NonNullable<ReturnType<typeof resolve>>, press?: PointerEvent) => {
      clearLightSnapFeedback()
      const state = read()
      if (state.install?.manual === 'segment') {
        if (!canAppendLightPoint(state.points, r.p)) return false
        if (!state.points.length) appendLightPoint(r.p, r.anchors)
        else finishClick(press, () => appendLightPoint(r.p, r.anchors))
        return false
      }
      if (state.install?.manual === 'rectangle' && state.points.length) {
        const first = state.anchors[0]
        if (!first?.normal || !r.hit || r.hit.targetId !== first.nodeId)
          throw Error('请在同一模型表面选择对角。')
        const origin = new Vector3(...state.points[0]!),
          normal = new Vector3(...first.normal).normalize()
        const axis = new Vector3(0, 1, 0).cross(normal)
        if (axis.lengthSq() < 0.001) axis.set(1, 0, 0)
        axis.normalize()
        const vertical = normal.clone().cross(axis).normalize()
        const diag = new Vector3(...r.p).sub(origin)
        if (
          Math.abs(diag.dot(normal)) > 0.025 ||
          normal.dot(r.normal.clone().transformDirection(frame().invert())) < 0.96
        )
          throw Error('第二点落在另一面，请在第一点所在面选择另一角。')
        const w = diag.dot(axis),
          h = diag.dot(vertical)
        if (Math.min(Math.abs(w), Math.abs(h)) < 0.04) throw Error('请点选矩形另一角。')
        const a = origin.clone().addScaledVector(axis, w)
        const corners = [
          origin,
          a,
          a.clone().addScaledVector(vertical, h),
          origin.clone().addScaledVector(vertical, h),
        ]
        const path = anchoredPath(
          first.nodeId,
          levelId,
          corners.map((p) => p.applyMatrix4(frame())),
          normal.transformDirection(frame()),
        )
        setDraft({ ...path, closed: true, curve: 'straight' })
        write({ automatic: first.nodeId, quick: 'auto', feedback: null, issue: '' })
        setCursor(null)
        return false
      }
      const contour = r.contour
      if (contour) {
        if (!canAppendLightPoint(state.points, r.p)) return false
        const close =
          state.points.length + r.turns.length > 2 &&
          new Vector3(...state.points[0]!).distanceTo(new Vector3(...r.p)) < 0.055
        const points = [...state.points, ...r.turns, ...(close ? [] : [r.p])]
        const applyContour = () => {
          write({
            contour,
            contourUndo: [...(state.contourUndo ?? []), state.points.length],
            settings: {
              ...state.settings,
              closed: close,
              frameSeat: contour.frameSeat,
              curve: 'straight',
              tangents: [],
              spanKinds: [],
            },
            points,
            anchors: close ? r.anchors.slice(0, -1) : r.anchors,
            issue: '',
            error: '',
          })
          setCursor(null)
        }
        if (close) finishClick(press, applyContour)
        else applyContour()
        return false
      }
      if (state.contour) write({ contour: undefined, contourUndo: undefined })
      const canopy = state.settings.canopy
      if (canopy) {
        const n = state.points.length
        if (n >= neededSupports(canopy)) return false
        const support = r.anchors.at(-1)
        if (!r.hit || !support || support.index !== n) throw new Error('请点选支撑物的表面。')
        const edge = state.canopyPick === 'edge' && (n === 0 || canopy.pattern === 'parallel')
        const addition = edge
          ? supportEdge(
              useScene.getState().nodes,
              r.hit.targetId,
              r.p,
              support.normal!,
              surfaceOffset(state.settings, r.normal),
            )
          : { points: [r.p], anchors: [support] }
        const points = [...state.points, ...addition.points]
        if (
          n >= 2 &&
          addition.anchors[0]?.nodeId === state.anchors[0]?.nodeId &&
          edge &&
          addition.points.every((p) =>
            state.points.some((q) => new Vector3(...p).distanceTo(new Vector3(...q)) < 0.05),
          )
        )
          throw new Error('这条支撑边已选中，请选对面。')
        if (!edge && n % 2 === 1 && !canAppendLightPoint(state.points, r.p))
          throw new Error('请把支撑边两端拉开。')
        const anchors = [
          ...state.anchors,
          ...addition.anchors.map((a, k) => ({ ...a, index: n + k })),
        ]
        clearLightSnapFeedback()
        write({ points, anchors, issue: '', error: '', feedback: null })
        setCursor(null)
        if (!n) frameInstallation(support.nodeId, r.hit.normal)
        return false
      }
      if (
        state.points.length > 2 &&
        new Vector3(...state.points[0]!).distanceTo(new Vector3(...r.p)) < 0.055
      ) {
        finishClick(press, () => setDraft({ closed: true }))
        return false
      }
      if (!state.install && !state.points.length && r.hit)
        frameInstallation(r.hit.targetId, r.hit.normal)
      appendLightPoint(r.p, r.anchors)
      if (r.hit) write({ elevation: r.p[1] })
      setCursor(null)
      return read().points.length > state.points.length
    }
    let pending = 0
    const unsubscribe = useLightDraft.subscribe((next, old) => {
      if (old.automatic && !next.automatic) setPicked(null)
      if (next.install !== old.install || next.settings.closed !== old.settings.closed)
        setHoveredFace(undefined)
      if (next.quick !== old.quick || next.settings !== old.settings) cancelAnimationFrame(pending)
    })
    const down = (e: PointerEvent) => {
      if (e.target !== canvas || e.button !== 0 || release || controls?.mouseButtons?.left) return
      const state = read()
      if (state.shape || (state.automatic && !state.brush)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (
          state.automatic &&
          state.install?.parts &&
          !state.install.part &&
          !state.install.manual
        ) {
          cancelAnimationFrame(pending)
          locateFace(e, true)
          if (!release) swallowNextClick(canvas)
          return
        }
        swallowNextClick()
        if (state.direct === 'column') band.current?.(e, controls)
        else if (state.automatic && !state.showOriginal && !state.settings.winding) {
          const { mouse, rect } = cast(e)
          const point = pickViewFocus(
            camera,
            ray.ray,
            mouse,
            rect,
            worldCable(draftPath(state), frame()),
          )
          if (point) setPicked({ id: state.automatic, point: point.toArray() })
        }
        return
      }
      if (state.settings.canopy && state.points.length >= neededSupports(state.settings.canopy))
        return
      if (state.automatic) {
        if (state.brush && state.settings.quickMount === 'bush') {
          e.preventDefault()
          e.stopImmediatePropagation()
          swallowNextClick()
          try {
            release = startBushBrush(
              e,
              canvas,
              levelId,
              (clientX, clientY) => {
                cast({ clientX, clientY })
                return ray.ray
              },
              controls,
              () => {
                release = undefined
              },
            )
          } catch (err) {
            write({ error: message(err) })
          }
        }
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      cancelAnimationFrame(pending)
      write({ frameOffer: undefined })
      const r = resolve(e, undefined, true)
      const before = read()
      try {
        if (!r || !place(r, e)) return
      } catch (err) {
        write({ error: message(err) })
        return
      } finally {
        if (!release) swallowNextClick(canvas)
      }
      const enabled = controls?.enabled
      if (controls) controls.enabled = false
      const plane = new Plane().setFromNormalAndCoplanarPoint(r.normal, r.world)
      const inverse = frame().invert()
      const move = (event: PointerEvent) => {
        if (
          event.pointerId !== e.pointerId ||
          Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 4
        )
          return
        cast(event)
        const next = ray.ray.intersectPlane(plane, new Vector3())
        if (!next) return
        const offset = next
          .applyMatrix4(inverse)
          .sub(new Vector3(...r.p))
          .toArray()
        const { settings, points } = read()
        setDraft(draftTangent(settings, points.length - 1, offset))
      }
      const up = (event: PointerEvent) => {
        if (event.pointerId === e.pointerId) release?.()
      }
      const lost = () => {
        release?.()
        write({ points: before.points, anchors: before.anchors, settings: before.settings })
      }
      release = () => {
        if (controls) controls.enabled = enabled ?? true
        window.removeEventListener('pointermove', move, true)
        window.removeEventListener('pointerup', up, true)
        window.removeEventListener('pointercancel', lost, true)
        window.removeEventListener('blur', lost)
        release = undefined
      }
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', up, true)
      window.addEventListener('pointercancel', lost, true)
      window.addEventListener('blur', lost)
    }
    const leave = () => {
      setHoveredFace(undefined)
      cancelAnimationFrame(pending)
      const current = read()
      if (!current.automatic && !current.shape && !current.frameOffer && !release) {
        setCursor(null)
        clearLightSnapFeedback()
        useViewer.getState().setHoveredId(null)
        if (current.feedback) write({ feedback: null, issue: '' })
      }
    }
    const hover = (e: PointerEvent) => {
      const { settings, points, install, automatic } = read()
      if (isReviewing(install, useLayerView.getState().review)) return
      if (automatic && install?.parts && !install.part && !install.manual) {
        cancelAnimationFrame(pending)
        if (!e.buttons) pending = requestAnimationFrame(() => locateFace(e, false))
        return
      }
      if (settings.canopy && points.length >= neededSupports(settings.canopy)) return
      if (e.buttons || release || read().automatic || read().shape || read().frameOffer) return
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => {
        if (release || read().automatic || read().shape || useLayerView.getState().hoverLine !== -1)
          return
        const r = resolve(e)
        useViewer.getState().setHoveredId((r?.hit?.targetId as AnyNodeId) ?? null)
        setCursor(r)
      })
    }
    let stamp = -1
    const planEvent = (e: GridEvent | NodeEvent, commit = false) => {
      const native = e.nativeEvent
      if (
        !(native?.target as Element | null)?.closest?.('[data-floorplan-scene]') ||
        read().automatic ||
        read().shape
      )
        return
      if (commit && native.timeStamp === stamp) return
      if (commit) stamp = native.timeStamp
      const { settings, points } = read()
      if (settings.canopy && points.length >= neededSupports(settings.canopy)) return
      if (!commit && read().frameOffer) return
      if (commit) write({ frameOffer: undefined })
      const r = resolve(native, e.position, commit)
      if (!r) return
      if (commit) {
        try {
          place(r)
        } catch (e) {
          invalid(message(e))
        }
      } else setCursor(r)
    }
    const click = (e: GridEvent | NodeEvent) => planEvent(e, true)
    const move = (e: GridEvent | NodeEvent) => planEvent(e)
    const key = (e: KeyboardEvent) => {
      if (
        read().confirmExit ||
        (e.target as Element)?.closest?.('input,select,textarea,[contenteditable=true]')
      )
        return
      if (
        (read().direct || read().automatic) &&
        (e.key === 'Delete' ||
          e.key === 'Backspace' ||
          ((e.metaKey || e.ctrlKey) &&
            ['z', 'y', 'x', 'v', 'd', 'a'].includes(e.key.toLowerCase())))
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const cfg = read().install
        if (e.key.toLowerCase() === 'a' && cfg && placedRows(cfg).length > 1 && !read().brush) {
          selectLine(ALL_LINES)
          return
        }
        if (
          read().install?.undoEdit &&
          (e.key === 'Backspace' || (e.key.toLowerCase() === 'z' && !e.shiftKey))
        ) {
          undoLineEdit()
          return
        }
        if (
          (e.key === 'Backspace' || (e.key.toLowerCase() === 'z' && !e.shiftKey)) &&
          (read().points.length || read().install?.lines?.length)
        ) {
          if (read().install?.lines?.length && (read().automatic || !read().points.length)) {
            undoPlacedLine()
            return
          }
          if (read().automatic) return
          else undoDrawingPoint()
        }
        return
      }
      if (e.key === 'Enter') {
        if ((e.target as Element)?.closest?.('button,[role=button]')) return
        e.preventDefault()
        e.stopImmediatePropagation()
        complete()
      }
      if (
        (e.key === 'Backspace' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z')) &&
        read().points.length
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        undoDrawingPoint()
      }
    }
    window.addEventListener('pointerdown', down, true)
    canvas.addEventListener('pointermove', hover)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('wheel', leave)
    window.addEventListener('blur', leave)
    window.addEventListener('keydown', key, true)
    emitter.on('tool:cancel', cancel)
    emitter.on('grid:click', click)
    emitter.on('node:click', click)
    emitter.on('grid:move', move)
    emitter.on('node:move', move)
    return () => {
      release?.()
      cancelAnimationFrame(pending)
      window.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', hover)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('wheel', leave)
      window.removeEventListener('blur', leave)
      unsubscribe()
      window.removeEventListener('keydown', key, true)
      emitter.off('tool:cancel', cancel)
      emitter.off('grid:click', click)
      emitter.off('node:click', click)
      emitter.off('grid:move', move)
      emitter.off('node:move', move)
      if (useEditor.getState().tool !== LIGHT_KIND) endLightPath()
      clearLightSnapFeedback()
      setInstallCamera()
      useViewer.getState().setHoveredId(null)
      write({ finish: null, cancel: null, frameOffer: undefined })
      usePlacementPreview.getState().clear()
      useInteractionScope.getState().endIf((s) => s.kind === 'drafting' && s.tool === LIGHT_KIND)
    }
  }, [levelId, camera, gl, controls])
  const following =
    followsFace(draft) || !!(draft.install?.face && draft.settings.closed && !draft.install.manual)
  const hovering = useLayerView((s) => s.hoverLine !== -1)
  const review = useLayerView((s) => s.review)
  const hidePlacement = !!draft.install && (hovering || isReviewing(draft.install, review))
  useEffect(() => {
    if (!hovering && !following && !draft.brush && (draft.automatic || draft.shape)) return
    const c = gl.domElement,
      prev = c.style.cursor
    c.style.cursor = hovering ? 'grab' : 'crosshair'
    return () => {
      c.style.cursor = prev
    }
  }, [hovering, following, draft.brush, draft.automatic, draft.shape, gl])
  const preview = useMemo(() => {
    const points =
      cursor &&
      !draft.settings.canopy &&
      !draft.automatic &&
      !draft.shape &&
      draft.points.length &&
      canAppendLightPoint(draft.points, cursor.p)
        ? [...draft.points, ...cursor.turns, cursor.p].slice(0, MAX_SUPPORTS)
        : draft.points
    if (points.length < 2 || !levelId) return null
    return StringLightNode.parse({
      ...(rows[0]?.settings ??
        draftPath({
          settings: draft.settings,
          extension: draft.extension,
          points,
          anchors: points.length > draft.points.length && cursor ? cursor.anchors : draft.anchors,
        })),
      id: draft.nodeId ?? previewIds[0],
      metadata: { lightDraft: true },
      parentId: levelId,
    })
  }, [
    cursor,
    rows,
    draft.extension,
    draft.settings,
    draft.shape,
    draft.automatic,
    draft.points,
    draft.anchors,
    draft.nodeId,
    previewIds,
    levelId,
  ])
  const extra = useMemo(
    () =>
      preview && draft.extra
        ? StringLightNode.parse({
            ...preview,
            id: previewIds[1],
            points: draft.extra.points,
            anchors: draft.extra.anchors,
            boundary: draft.extra.boundary,
          })
        : null,
    [preview, draft.extra, previewIds],
  )
  const issue = useMemo(() => {
    try {
      return (preview && lightLayoutIssue(preview)) || (extra && lightLayoutIssue(extra)) || ''
    } catch (e) {
      return message(e)
    }
  }, [preview, extra])
  const visual = useMemo(
    () => (preview && issue ? { ...preview, colors: ['#ff382b'], cableColor: '#ff382b' } : preview),
    [preview, issue],
  )
  useEffect(() => {
    if (hidePlacement && !draft.nodeId) return
    if (preview && (cursor || draft.automatic || draft.feedback || issue))
      useLightDraft.setState({ issue })
    if (draft.nodeId) {
      if (visual && !draft.showOriginal) useLiveNodeOverrides.getState().set(draft.nodeId, visual)
      return () => useLiveNodeOverrides.getState().clear(draft.nodeId!)
    }
    usePlacementPreview.getState().set(visual as never, null, [], extra ? [extra as never] : [])
    return () => usePlacementPreview.getState().clear()
  }, [
    hidePlacement,
    visual,
    extra,
    draft.nodeId,
    draft.showOriginal,
    preview,
    issue,
    cursor,
    draft.automatic,
    draft.feedback,
  ])
  // Comparison temporarily displays the saved geometry. Draft supports
  // would point to the wrong lamps until the button is released.
  if (draft.showOriginal) return null
  const level = levelId ? sceneRegistry.nodes.get(levelId) : undefined
  level?.updateWorldMatrix(true, false)
  const m = level?.matrixWorld.clone() ?? new Matrix4()
  m.multiply(new Matrix4().makeTranslation(...draft.settings.position)).multiply(
    new Matrix4().makeRotationFromEuler(new Euler(...draft.settings.rotation)),
  )
  // A clipped contour can have fewer real corners than its stored supports.
  // Show the cable that will be committed, never handles behind the wall.
  const outline =
    visual &&
    ((draft.automatic && ['fence', 'eave', 'rim'].includes(visual.quickMount ?? '')) ||
      (!cursor && draft.extension?.count === draft.points.length))
      ? worldCable(visual, m)
      : undefined
  const frameOutline =
    draft.automatic &&
    visual &&
    (visual.frameSeat || visual.modelPart || draft.install?.manual === 'rectangle')
      ? worldCable(visual, m)
      : undefined
  const guide = frameOutline ?? outline
  // Track the clicked part of the final cable even when a side switch moves it.
  // A distant hidden lamp on another side of a loop must not dim the scene.
  const adjustment =
    visual && picked && picked.id === draft.automatic && !draft.brush
      ? nearestSurfaceEdges(
          (guide ?? worldCable(visual, m)).map((points) => ({ points })),
          new Vector3(...picked.point),
        )[0]?.nearest
      : undefined
  const face =
    visual && draft.install?.face && draft.automatic && !draft.install.manual
      ? (draft.settings.closed && hoveredFace) || draft.install.face
      : undefined
  const activeLine = face && !draft.settings.closed ? faceLine(face) : undefined
  const guideLines = activeLine && visual ? worldCable(visual, m) : undefined
  return (
    <InstallViewport rows={rows}>
      {activeLine &&
        visual &&
        draft.install?.editingLine &&
        visual.points.length === 2 &&
        formAllowed(visual) && <LineGrips value={visual} matrix={m} />}
      {face && (
        <>
          <GuideStroke
            outline
            area
            subtle
            lines={[
              [...face.corners, face.corners[0]!],
              ...(face.holes ?? []).map((hole) => [...hole, hole[0]!]),
            ]}
            point={face.corners[0]!}
          />
          {activeLine && (
            <GuideStroke
              lines={guideLines ?? [activeLine]}
              point={guideLines?.[0]?.[0] ?? activeLine[0]}
              invalid={!!issue}
            />
          )}
        </>
      )}
      {(draft.contour || cursor?.contour) && (
        <GuideStroke
          outline
          point={draft.feedback?.point ?? (draft.contour ?? cursor!.contour!).hit.point}
          lines={[(draft.contour ?? cursor!.contour!).line]}
        />
      )}
      {frameOutline?.[0]?.[0] && draft.automatic && !rows[0]?.reason && (
        <GuideStroke outline point={frameOutline[0][0]} lines={frameOutline} />
      )}
      {draft.install || draft.contour || adjustment || (draft.automatic && guide?.length) ? (
        <LightViewFocus
          passive={!!draft.install || !!draft.contour}
          levelId={levelId}
          readPoint={() => adjustment}
          guide={draft.contour ? [draft.contour.line] : guide}
        >
          {draft.automatic &&
            visual?.frameSeat &&
            !visual.frameSeat.sides &&
            !!frameOutline?.length &&
            !rows[0]?.reason && (
              <FrameGrip id={draft.automatic} seat={visual.frameSeat} paths={frameOutline} />
            )}

          {draft.automatic &&
            visual?.quickMount === 'fence' &&
            visual.railSeat &&
            outline?.length && (
              <RailGrip
                paths={outline}
                id={draft.automatic}
                seat={visual.railSeat}
                side={visual.fenceSide ?? 1}
              />
            )}
          {draft.automatic && visual?.quickMount === 'rim' && (
            <RimGrip id={draft.automatic} value={visual} />
          )}
        </LightViewFocus>
      ) : null}
      {draft.automatic &&
        levelId &&
        visual &&
        typeof visual.frameRange === 'object' &&
        !rows[0]?.reason && (
          <FrameEndpoints id={draft.automatic} levelId={levelId} value={visual} />
        )}
      {draft.direct === 'column' && draft.automatic && draft.settings.winding && (
        <ColumnBand drag={band} id={draft.automatic} />
      )}
      {extra && (
        <group matrix={m} matrixAutoUpdate={false}>
          <LightVisual
            node={issue ? { ...extra, cableColor: '#ff382b', colors: ['#ff382b'] } : extra}
          />
        </group>
      )}
      {visual && !draft.automatic && !outline && (
        <group matrix={m} matrixAutoUpdate={false}>
          {visual.canopy && <CanopyHandle draft value={visual} />}
          <PathGuide
            value={visual}
            invalid={!!issue}
            selected={draft.shape ? -1 : draft.points.length - 1}
          />
        </group>
      )}
      {visual && draft.points.length >= 2 && hasDrops(visual) && (
        <group matrix={m} matrixAutoUpdate={false}>
          <DropHandle draft value={{ ...visual, points: draft.points }} />
        </group>
      )}
      {visual?.winding ? (
        <group matrix={m} matrixAutoUpdate={false}>
          <WindingHandles draft value={visual} />
        </group>
      ) : outline ? (
        outline[0]?.[0] && (
          <GuideStroke
            outline={!!draft.automatic}
            point={adjustment?.toArray() ?? outline[0][0]}
            lines={outline}
            invalid={!!issue}
          />
        )
      ) : face ||
        (draft.automatic &&
          (frameOutline || draft.settings.frameRange || draft.settings.foliage?.density)) ? null : (
        <DrawingFeedback
          points={draft.points}
          frame={m}
          feedback={draft.feedback}
          lines={
            visual && !draft.automatic && !draft.shape && !draft.settings.canopy
              ? worldCable(visual, m)
              : undefined
          }
          invalid={!!issue}
        />
      )}
      {visual && !draft.nodeId && !rows[0]?.reason && (
        <group matrix={m} matrixAutoUpdate={false}>
          <LightVisual node={visual} />
        </group>
      )}
    </InstallViewport>
  )
}
