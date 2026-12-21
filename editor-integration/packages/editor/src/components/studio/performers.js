import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createWalker, selectBody, walkerAsset } from '../editor/first-person/walker'
import { cast, movementClip } from '../editor/first-person/walker-state'

const V = T.Vector3
export async function performers(scene, invalidateShadow, appearance) {
  const white = new T.MeshStandardMaterial({ color: 0xf7f6ee })
  const glb = await new GLTFLoader().loadAsync(walkerAsset)
  const tex = document.createElement('canvas')
  tex.width = tex.height = 128
  const ctx = tex.getContext('2d'),
    gr = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,237,144,1)')
  gr.addColorStop(0.24, 'rgba(255,181,82,.45)')
  gr.addColorStop(1, 'rgba(255,149,31,0)')
  ctx.fillStyle = gr
  ctx.fillRect(0, 0, 128, 128)
  // Studio takes store a palette index in the original order.
  const rigs = [],
    styles = [0, 4, 1, 3, 2, 5].map((i) => cast[i].mesh)
  function createRig(name) {
    const { root: walker, mixer, actions } = createWalker(glb.scene, glb.animations)
    scene.add(walker)
    const person = selectBody(walker, name)
    const animations = [0, 1.5, 3].map((speed) =>
      actions.get(movementClip(speed, true, false)).play(),
    )
    const shadow = new T.Mesh(
      new T.PlaneGeometry(1.45, 1.75),
      new T.MeshBasicMaterial({
        map: new T.CanvasTexture(tex),
        transparent: true,
        color: 0x140e0a,
        opacity: 0.78,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    scene.add(shadow)
    const arms = ['upperarm_r', 'lowerarm_r', 'upperarm_l', 'lowerarm_l'].map((n) =>
      walker.getObjectByName(n),
    )
    return {
      name,
      walker,
      person,
      animations,
      mixer,
      shadow,
      normal: person.material,
      arms,
      base: arms.map((b) => b.quaternion.clone()),
    }
  }
  function castFor(actors, whiteMode) {
    invalidateShadow()
    actors.forEach((p, i) => {
      const name = styles[p.style % styles.length]
      if (!rigs[i]) rigs.push(createRig(name))
      const r = rigs[i]
      if (r.name !== name) {
        r.person.material = r.normal
        r.pose = undefined
        r.name = name
        r.person = selectBody(r.walker, name)
        r.normal = r.person.material
      }
    })
    for (const r of rigs.slice(actors.length)) {
      r.pose = undefined
      r.walker.visible = r.shadow.visible = false
    }
    clay(whiteMode)
  }
  function actor(t, frame, eyes = false, index = 0, wave = -1, carry = false) {
    const { walker, shadow, mixer, animations, arms, base } = rigs[index]
    const pose = [
      t,
      frame.x,
      frame.z,
      frame.lift,
      frame.floor,
      frame.a,
      frame.stride,
      frame.speed,
      eyes,
      wave,
      carry,
    ]
    const previous = rigs[index].pose
    // Each lens samples the same performance. Reapply only changed poses,
    // including first-person visibility and the contact shadow's floor.
    if (previous && pose.every((value, i) => value === previous[i])) return
    invalidateShadow()
    rigs[index].pose = pose
    rigs[index].boundsDirty = true
    walker.visible = shadow.visible = !eyes && (!index || !!frame)
    if (!walker.visible) return
    walker.position.set(frame.x, frame.lift || 0, frame.z)

    walker.rotation.y = frame ? frame.a : Math.PI / 2 + (t * Math.PI) / 8
    shadow.position.copy(walker.position)
    shadow.position.y = 0.014 + (frame?.floor || 0)
    const stride = frame?.stride ?? t * 1.276,
      speed = frame?.speed ?? 1.276
    const moving = Math.min(1, speed / 0.75),
      run = Math.min(1, Math.max(0, (speed - 1.65) / 0.9))
    const weights = [1 - moving, moving * (1 - run), moving * run]
    arms.forEach((bone, i) => {
      bone.quaternion.copy(base[i])
    })
    animations.forEach((a, i) => {
      a.setEffectiveWeight(weights[i])
      a.time = (i ? stride / (i === 1 ? 1.34 : 2.7) : t) % a.getClip().duration
    })
    mixer.update(0)
    arms.forEach((bone, i) => {
      base[i].copy(bone.quaternion)
    })
    if (carry) {
      const forward = walker.quaternion
      arms.forEach((bone, i) => {
        const local = new V(0, 1, 0).applyQuaternion(bone.quaternion)
        const target =
          i % 2 === 0 ? new V(i < 2 ? -0.16 : 0.16, -1, 0.23) : new V(i < 2 ? 0.15 : -0.15, 0.01, 1)
        target
          .normalize()
          .applyQuaternion(forward)
          .applyQuaternion(bone.parent.getWorldQuaternion(new T.Quaternion()).invert())
        bone.quaternion.premultiply(new T.Quaternion().setFromUnitVectors(local, target))
      })
    }
    if (wave >= 0 && wave < 1.6) {
      const blend =
        T.MathUtils.smoothstep(wave, 0, 0.29) * (1 - T.MathUtils.smoothstep(wave, 1.25, 1.6))
      const target = [new V(-0.82, 0.28, 0.44), new V(0.4 * Math.sin(wave * 13), 1, 0.16)]
      arms.slice(0, 2).forEach((bone, i) => {
        const intoParent = bone.parent.getWorldQuaternion(new T.Quaternion()).invert()
        const goal = target[i]
          .normalize()
          .applyQuaternion(walker.quaternion)
          .applyQuaternion(intoParent)
        const local = new V(0, 1, 0).applyQuaternion(bone.quaternion)
        const q = new T.Quaternion().setFromUnitVectors(local, goal).multiply(bone.quaternion)
        bone.quaternion.slerp(q, blend)
      })
    }
  }

  function clay(on) {
    rigs.forEach((r) => {
      r.person.material = on ? white : r.normal
    })
    appearance(on)
  }
  function actorHit(ray) {
    let id = null,
      nearest = Infinity
    for (const [i, { walker, person }] of rigs.entries()) {
      if (!walker.visible || !person.visible) continue
      if (person.isSkinnedMesh && rigs[i].boundsDirty) {
        person.computeBoundingSphere()
        rigs[i].boundsDirty = false
      }
      const hit = ray.intersectObject(person, true)[0]
      if (hit && hit.distance < nearest) {
        nearest = hit.distance
        id = i
      }
    }
    return id == null ? null : { index: id, object: rigs[id].person, distance: nearest }
  }
  function pickActor(ray, overhead) {
    const hit = actorHit(ray)
    if (hit || !overhead) return hit?.index ?? null
    let id = null,
      nearest = Infinity
    for (const [i, { walker }] of rigs.entries()) {
      if (!walker.visible) continue
      const foot = walker.position.clone().add(new V(0, 0.22, 0)),
        head = foot.clone().setY(1.65)
      const dist = ray.ray.distanceSqToSegment(foot, head)
      if (dist < 0.13 && dist < nearest) {
        nearest = dist
        id = i
      }
    }
    return id
  }

  return {
    actor,
    castFor,
    clay,
    pickActor,
    actorHit,
    actorObject: (index) => rigs[index]?.person,
    dispose() {
      for (const rig of rigs) rig.mixer.stopAllAction()
      white.dispose()
      const resources = new Set()
      for (const root of [scene, glb.scene])
        root.traverse((o) => {
          if (o.geometry) resources.add(o.geometry)
          if (o.skeleton) resources.add(o.skeleton)
          for (const m of [].concat(o.material || [])) {
            resources.add(m)
            if (m.map) resources.add(m.map)
          }
        })
      for (const resource of resources) resource.dispose()
    },
  }
}
