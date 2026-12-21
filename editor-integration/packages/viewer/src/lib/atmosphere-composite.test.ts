import { expect, test } from 'bun:test'
import { PerspectiveCamera, Scene } from 'three'
import { PassNode } from 'three/webgpu'
import { createAtmosphereComposite } from './atmosphere-composite'

test('a viewport and monitor share the shader layout, never their render textures', () => {
  const scene = new Scene(),
    cam = new PerspectiveCamera(),
    light = createAtmosphereComposite()
  const a = new PassNode(PassNode.COLOR, scene, cam),
    b = new PassNode(PassNode.COLOR, scene, cam)
  const x = light.attach(a),
    y = light.attach(b)
  try {
    a.setSize(1604, 1200)
    b.setSize(384, 216)
    expect(a.getMRT()).toBeTruthy()
    for (const pass of [a, b]) {
      expect(pass.renderTarget).toMatchObject({
        resolveColorBuffer: true,
        storeMultisampledColorBuffer: false,
        storeMultisampledDepthBuffer: true,
      })
    }
    expect(a.getMRT()).toBe(b.getMRT())
    expect(x.glow.lens).not.toBe(y.glow.lens)
    for (const name of ['output', 'depth', 'emission', 'normal']) {
      expect(a.getTexture(name)).not.toBe(b.getTexture(name))
    }
    expect(a.renderTarget.width).toBe(1604)
    expect(b.renderTarget.width).toBe(384)
  } finally {
    x.glow.dispose()
    y.glow.dispose()
    a.dispose()
    b.dispose()
  }
})
