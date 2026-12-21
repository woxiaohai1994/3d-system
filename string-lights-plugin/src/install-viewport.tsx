'use client'
import { emitter, sceneRegistry, useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { sceneSurfaceBounds, sceneSurfaceTargets } from '@pascal-app/editor/surfaces'
import { registerViewFocus, useViewer } from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Box3, Euler, type Group, Matrix4, type Object3D, Vector3 } from 'three'
import { installedLights } from './installed'
import { applyLightView } from './install-view'
import { Html } from '@react-three/drei'
import { updateScope, toggleTarget, samePath, isReviewing, type InstallRow } from './install-plan'
import { PlacedHitTest } from './placed-lights'
import { useLayerView } from './light-layers'
import { LightVisual } from './renderer'
import { StringLightNode } from './schema'
import { useLightDraft } from './store'
import { useText } from './controls'
import { Box, Focus, Globe2, Scan, Sun } from 'lucide-react'

const cameraButton =
  'flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10 aria-pressed:bg-violet-400/25 aria-pressed:text-violet-200'

function targetBounds(obj: Object3D, id: string) {
  obj.updateWorldMatrix(true, true)
  const box = new Box3().setFromObject(obj)
  return box.isEmpty() ? (sceneSurfaceBounds({ targetIds: [id] }) ?? box) : box
}

function TargetMarker({ row, number }: { row: InstallRow; number: number }) {
  const obj = row.part?.object ?? sceneRegistry.nodes.get(row.id)
  const position = useMemo(() => {
    if (!obj) return
    const box = targetBounds(obj, row.id)
    if (!box.isEmpty()) return box.getCenter(new Vector3())
  }, [obj, row.id])
  if (!position) return null
  return (
    <Html center position={position} zIndexRange={[23, 20]}>
      <button
        type="button"
        data-install-target={number}
        aria-pressed={!!row.settings}
        aria-label={number + ' · ' + row.label}
        title={row.reason || row.label}
        disabled={!!row.reason && row.reason !== '已排除'}
        className="grid size-6 place-items-center rounded-full border border-white/80 bg-zinc-700/85 text-xs font-semibold text-white shadow-md hover:scale-110 aria-pressed:bg-violet-600 disabled:opacity-65"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          toggleTarget(row)
        }}
      >
        {number}
      </button>
    </Html>
  )
}
function PreviewRow({ row }: { row: InstallRow }) {
  const id = useMemo(() => StringLightNode.shape.id.parse(undefined), [])
  const node = useMemo(
    () =>
      StringLightNode.parse({
        ...row.settings,
        parentId: row.levelId,
        id,
        metadata: { lightDraft: true },
      }),
    [row, id],
  )
  const level = sceneRegistry.nodes.get(row.levelId)
  if (!level) return null
  level.updateWorldMatrix(true, false)
  const matrix = level.matrixWorld
    .clone()
    .multiply(new Matrix4().makeTranslation(...node.position))
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...node.rotation)))
  return (
    <group matrixAutoUpdate={false} matrix={matrix}>
      <LightVisual node={node} />
    </group>
  )
}

export function InstallViewport({ children, rows }: { children: ReactNode; rows: InstallRow[] }) {
  const group = useRef<Group>(null)
  const { scene, camera, controls, invalidate, size } = useThree()
  const cfg = useLightDraft((d) => d.install)
  const contourId = useLightDraft((d) => d.contour?.hit.targetId)
  const enabled = useEditor((s) => !s.isPreviewMode && !s.isCaptureMode && s.viewMode !== '2d')
  const active = !!cfg && enabled
  const t = useText()
  const [fill, setFill] = useState(true)
  const focusPose = useRef<{ center: Vector3; extent: Vector3; front: Vector3 } | null>(null)
  const review = useLayerView((s) => s.review)
  const hovering = useLayerView((s) => s.hoverLine !== -1)
  const reviewing = hovering || isReviewing(cfg, review)
  const rig = controls as {
    getTarget: (out: Vector3, end: boolean) => Vector3
    smoothTime: number
    normalizeRotations: () => void
    setOrbitCenter?: (
      point: Vector3 | null,
      options?: { panTargets: () => readonly string[] },
    ) => void
    setLookAt: (
      x: number,
      y: number,
      z: number,
      tx: number,
      ty: number,
      tz: number,
      smooth: boolean,
    ) => unknown
    zoomTo: (zoom: number, smooth: boolean) => unknown
  } | null
  const isolate = !!cfg && enabled && cfg.focus
  const selectionKey = !enabled
    ? ''
    : rows.length
      ? rows.map((r) => r.key).join('|')
      : (cfg?.selected.join('|') ?? contourId ?? '')
  const existingKey = Object.keys(cfg?.existing ?? {}).join('|')
  // biome-ignore lint/correctness/useExhaustiveDependencies: Only target membership changes require rebuilding the instance proxies during pointer moves.
  useLayoutEffect(() => {
    if (!selectionKey || !group.current) return
    const roots = new Set<Object3D>([group.current])
    const ids = new Set<string>()
    const activeRows = rows.length
      ? rows
      : (cfg?.selected ?? [contourId!]).map((id) => ({ id }) as InstallRow)
    for (const row of activeRows) {
      const obj = row.part?.object ?? sceneRegistry.nodes.get(row.id)
      if (obj) roots.add(obj)
      ids.add(row.id)
    }
    for (const id of Object.keys(cfg?.existing ?? {})) {
      const object = sceneRegistry.nodes.get(id)
      if (object) roots.add(object)
    }
    const index = installedLights(useScene.getState().nodes)
    const surroundings =
      cfg && !isolate
        ? sceneSurfaceTargets()
            .filter(({ id }) => !index.hosts.has(id))
            .map(({ id, object }) => ({
              id,
              object,
              attachments: index.byHost.get(id)?.flatMap((light) => {
                const lamps = sceneRegistry.nodes.get(light.id)
                return lamps ? [lamps] : []
              }),
            }))
        : undefined
    const release = registerViewFocus(scene, {
      camera,
      selection: {
        roots,
        ids,
        surroundings,
        isolate: isolate ? { ambientFloor: fill ? 1.6 : 0 } : undefined,
      },
      passThrough: true,
      point: () => undefined,
      cast: () => null,
    })
    invalidate()
    return () => {
      release()
      invalidate()
    }
  }, [selectionKey, existingKey, scene, camera, invalidate, isolate, fill])
  const original = useRef<Parameters<typeof applyLightView>[0] | null>(null)
  const previous = useRef('')
  const glide = useCallback(
    (pose: Parameters<typeof applyLightView>[0], pivot: Vector3 | null) => {
      if (!rig) return applyLightView(pose, camera)
      emitter.emit('camera-controls:cancel-pose', undefined)
      // Setting the orbit pivot also retargets the camera. Start the flight at
      // the actual view, including when another flight is interrupted.
      if (pivot) {
        const from = camera.getWorldPosition(new Vector3())
        const target = rig.getTarget(new Vector3(), false)
        rig.setOrbitCenter?.(pivot, {
          panTargets: () => useLightDraft.getState().install?.selected ?? [],
        })
        rig.setLookAt(...from.toArray(), ...target.toArray(), false)
      } else rig.setOrbitCenter?.(null)
      const damping = rig.smoothTime
      rig.smoothTime = 0.065
      const move = rig.setLookAt(...pose.position, ...pose.target, true)
      rig.normalizeRotations()
      const zoom =
        'isOrthographicCamera' in camera && pose.viewWidth
          ? rig.zoomTo(
              (camera.zoom * 2) / (camera.projectionMatrix.elements[0] * pose.viewWidth),
              true,
            )
          : undefined
      if (damping !== rig.smoothTime) {
        void Promise.all([move, zoom]).finally(() => {
          if (rig.smoothTime === 0.065) rig.smoothTime = damping
        })
      }
      invalidate()
    },
    [camera, rig, invalidate],
  )
  const restoreView = useCallback(() => {
    if (original.current) glide(original.current, null)
  }, [glide])
  const frame = useCallback(
    (angle?: 'front' | 'angled', initial?: Vector3) => {
      const pose = focusPose.current
      if (!pose || !original.current) return
      const { center, extent, front } = pose
      const dir = initial ?? front.clone()
      if (angle === 'angled')
        dir
          .addScaledVector(new Vector3(front.z, 0, -front.x), 0.62)
          .setY(0.42)
          .normalize()
      const aspect = size.width / Math.max(1, size.height)
      const right = new Vector3(dir.z, 0, -dir.x).normalize()
      const up = new Vector3().crossVectors(dir, right)
      const span = (axis: Vector3) =>
        Math.abs(axis.x) * extent.x + Math.abs(axis.y) * extent.y + Math.abs(axis.z) * extent.z
      const width = Math.max(0.45, span(right), span(up) * aspect) * (isolate ? 1.28 : 1.68)
      const distance =
        'isOrthographicCamera' in camera
          ? Math.max(5, extent.length())
          : (width * camera.projectionMatrix.elements[0]) / 2 + span(dir) * 0.5
      const eye = center.clone().addScaledVector(dir, distance)
      glide(
        {
          ...original.current,
          position: eye.toArray(),
          target: center.toArray(),
          viewWidth: width,
        },
        center,
      )
    },
    [glide, camera, size.width, size.height, isolate],
  )
  useLayoutEffect(() => {
    if (!active) return
    const eye = camera.getWorldPosition(new Vector3())
    const target =
      (controls as { getTarget?: (out: Vector3, end: boolean) => Vector3 } | null)?.getTarget?.(
        new Vector3(),
        false,
      ) ?? camera.getWorldDirection(new Vector3()).multiplyScalar(5).add(eye)
    const ortho = 'isOrthographicCamera' in camera
    original.current = {
      position: eye.toArray(),
      target: target.toArray(),
      projection: ortho ? 'orthographic' : 'perspective',
      viewWidth: (2 * (ortho ? 1 : eye.distanceTo(target))) / camera.projectionMatrix.elements[0],
      fov: 'fov' in camera ? Number(camera.fov) : 50,
    }
    const viewer = useViewer.getState(),
      section = viewer.sectionPreview
    return () => {
      previous.current = ''
      restoreView()
      if (useViewer.getState().sectionPreview !== section) viewer.setSectionPreview(!!section)
      original.current = null
      focusPose.current = null
      invalidate()
    }
  }, [active, camera, controls, invalidate, restoreView])
  useLayoutEffect(() => {
    if (!cfg || !active || !group.current) return
    const targets = rows.length ? rows.map((row) => row.id) : cfg.selected
    const parts = rows.flatMap((r) => (r.part ? [r.part.object] : []))
    const draft = useLightDraft.getState()
    invalidate()
    const key = JSON.stringify([
      targets,
      cfg.focus,
      cfg.part,
      cfg.flip,
      cfg.scope,
      draft.settings.frameRange && Math.sign(draft.anchors[0]?.localPosition[2] ?? 0),
    ])
    if (key === previous.current) return
    const objects = parts.length ? parts : targets.map((id) => sceneRegistry.nodes.get(id))
    const box = new Box3()
    objects.forEach((obj, i) => {
      if (obj) box.union(targetBounds(obj, targets[i]!))
    })
    if (box.isEmpty()) return
    previous.current = key
    const center = box.getCenter(new Vector3()),
      extent = box.getSize(new Vector3())
    const face = rows[0]?.settings?.anchors[0]?.normal ?? draft.anchors[0]?.normal
    const level = sceneRegistry.nodes.get(useViewer.getState().selection.levelId ?? '')
    const incoming = camera.getWorldDirection(new Vector3()).negate()
    let dir = incoming.clone()
    if (
      (!cfg.face || cfg.face.stations) &&
      (face || draft.settings.quickMount === 'fence') &&
      level &&
      !draft.settings.foliage &&
      !draft.settings.winding &&
      (targets.length === 1 || cfg.scope === 'facade' || cfg.scope === 'parts')
    ) {
      if (face && draft.settings.quickMount !== 'fence')
        dir = new Vector3(...face).transformDirection(level.matrixWorld)
      if (draft.settings.quickMount === 'fence') {
        const a = draft.points[0]!,
          b = draft.points.at(-1)!
        const side = new Vector3(b[2] - a[2], 0, a[0] - b[0]).transformDirection(level.matrixWorld)
        if (side.lengthSq() > 0.5)
          dir = side
            .multiplyScalar(side.dot(dir) < 0 ? -1 : 1)
            .setY(0.14)
            .normalize()
      }
    }
    if (Math.abs(dir.y) > 0.98) dir.z += 0.22
    dir.normalize()
    const front = dir.clone().setY(0)
    // The picked face is already in world space. Keep its front stable while
    // the preview follows other surfaces or the user orbits the target.
    if (cfg.face && Math.abs(cfg.face.normal[1]) < 0.85) {
      front.fromArray(cfg.face.normal).setY(0)
      if (front.dot(dir) < 0) front.negate()
    }
    if (front.lengthSq() < 0.001) front.set(0, 0, 1)
    front.normalize()
    focusPose.current = { center, extent, front }
    frame(
      undefined,
      !cfg.focus ? incoming : cfg.face && Math.abs(cfg.face.normal[1]) < 0.85 ? front : dir,
    )
  }, [cfg, rows, camera, active, invalidate, frame])
  return (
    <group ref={group}>
      {active && (
        <Html
          calculatePosition={(_, __, viewport) => [viewport.width - 16, 100]}
          zIndexRange={[31, 31]}
          onOcclude={() => {}}
        >
          <div
            data-install-camera=""
            className="flex w-max -translate-x-full items-center gap-1 rounded-xl border border-white/15 bg-zinc-950/85 p-1 text-xs font-medium text-zinc-100 shadow-lg"
          >
            <button type="button" className={cameraButton} onClick={() => frame('front')}>
              <Scan size={14} />
              {t('正视', 'Front')}
            </button>
            <button type="button" className={cameraButton} onClick={() => frame('angled')}>
              <Box size={14} />
              {t('斜视', 'Angle')}
            </button>
            <span className="mx-0.5 h-4 w-px bg-white/20" />
            {cfg.focus && (
              <button
                type="button"
                aria-pressed={fill}
                className={cameraButton}
                onClick={() => setFill((v) => !v)}
                title={t('仅为安装视图补光', 'Fill light for this view only')}
              >
                <Sun size={14} />
                {t('补光', 'Fill')}
              </button>
            )}
            <button
              type="button"
              className={cameraButton}
              aria-pressed={!cfg.focus}
              onClick={() => updateScope({ focus: false })}
              title={t('自动隐藏挡在目标前的物品', 'Hide foreground obstructions')}
            >
              <Globe2 size={14} />
              {t('全景', 'Scene')}
            </button>
            <button
              type="button"
              className={cameraButton}
              aria-pressed={cfg.focus}
              onClick={() => updateScope({ focus: true })}
            >
              <Focus size={14} />
              {t('单独', 'Solo')}
            </button>
          </div>
        </Html>
      )}
      {active && <PlacedHitTest />}
      {!reviewing && children}
      {cfg?.lines?.map((row) =>
        !reviewing && rows[0]?.settings && samePath(row.settings!, rows[0].settings) ? null : (
          <PreviewRow key={row.key} row={row} />
        ),
      )}
      {!reviewing &&
        active &&
        rows.length > 1 &&
        rows.map((row, i) => <TargetMarker key={'target-' + row.key} row={row} number={i + 1} />)}
      {!reviewing &&
        rows.slice(1).map((row) => (row.settings ? <PreviewRow key={row.key} row={row} /> : null))}
    </group>
  )
}
