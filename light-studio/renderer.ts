import {
  WebGLRenderer,
  Scene,
  Camera,
  InstancedBufferGeometry,
  InstancedBufferAttribute,
  PlaneGeometry,
  RawShaderMaterial,
  Mesh,
  Vector2,
  DynamicDrawUsage,
} from 'three'
import { backgrounds, effectPresets, emission, lamps, type Settings } from './model'
import { preparePalette } from './color-balance'
import { bulbOptics } from './bulb-optics'

// Each instance bounds the optical rays for one bulb in an orthographic view.
// Two passes keep the bloom of one bulb behind the surfaces of its neighbours.
const vertex = `
precision highp float;
attribute vec3 position;
attribute float bulbIndex;
attribute float power;
attribute vec3 tint;
attribute vec3 pigment;
uniform vec2 viewport;
uniform float radius;
uniform float pitch;
uniform float count;
uniform float extent;
varying vec2 p;
varying vec3 bulbColor;
varying vec3 bulbDye;
varying float energy;
varying float lampIndex;
void main() {
  p = position.xy * (2.0 * extent);
  vec2 centre = vec2((bulbIndex - .5 * (count - 1.0)) * pitch, 0.);
  gl_Position = vec4((centre + p * radius) * 2.0 / viewport, 0., 1.);
  bulbColor = tint;
  bulbDye = pigment;
  energy = power;
  lampIndex = bulbIndex;
}`
const fragment = `
precision highp float;
varying vec2 p;
varying vec3 bulbColor;
varying vec3 bulbDye;
varying float energy;
varying float lampIndex;
uniform float pass;
uniform float bloom;
uniform float radius;
uniform float frost;
uniform float flatFinish;
uniform float count;
uniform float pitch;
${bulbOptics}
void main() {
  float r2 = dot(p,p);
  float r = sqrt(r2);
  float light = 1.0 - exp(-energy * mix(1.18,.84,frost));
  vec3 dye = bulbDye;
  if(flatFinish > .5) {
    float aa = max(.004,.84/radius);
    float alpha;
    if (pass < .5) {
      // Keep each coloured core clear of its neighbours' halos, even when a
      // dim lamp is next to a bright one on a transparent plate.
      float spacing = pitch/radius;
      float nearest = clamp(floor(lampIndex+p.x/spacing+.5),0.,count-1.);
      float nearestRadius = length(p-vec2((nearest-lampIndex)*spacing,0.));
      float outside = smoothstep(1.-aa,1.+aa,nearestRadius);
      float d = max(0.,r-1.)/(.65+.20*bloom);
      float corona = .46*exp(-1.65*d-1.2*d*d) + .06*exp(-1.1*d-.32*d*d);
      alpha = outside*min(.85,corona*bloom)*pow(energy,1.15);
    } else {
      alpha = energy*(1.-smoothstep(1.-aa,1.+aa,r));
    }
    if(alpha < .0019) discard;
    gl_FragColor = vec4(bulbColor,clamp(alpha,0.,1.));
    return;
  }
  if (pass < .5) {
    // A three-scale Gaussian point-spread profile, in bulb-radius units.
    float spread = (.70 + .58 * light + .07*frost) * mix(1.35,1.,frost);
    float d = r / spread;
    float wide = (.32 * exp(-d*d*2.8) + mix(.40,.28,frost) * exp(-d*d*.50)
                 + mix(.17,.12,frost) * exp(-d*d*.115)) * pow(light,1.55) * bloom;
    wide *= 1. - smoothstep(mix(5.0,4.4,frost),mix(6.6,5.5,frost),r);
    wide = min(.9,wide);
    // The finite luminous aperture also spills a high-intensity near halo
    // just beyond the glass. It follows the bulb pulse, including at its rim.
    float gap = max(0.,r-.76);
    float nearGlow = min(.82,mix(.53,.39,frost)*exp(-gap*gap*3.6)*light*light*bloom);
    float alpha = nearGlow + wide*(1.-nearGlow);
    if (alpha < .0019) discard;
    vec3 coreTint = mix(bulbColor,vec3(max(max(bulbColor.r,bulbColor.g),bulbColor.b)),.42*light);
    vec3 rgb = coreTint*nearGlow + mix(dye,bulbColor,.14)*wide*(1.-nearGlow);
    gl_FragColor = vec4(rgb/alpha,alpha);
    return;
  }
  float pixel = 1./radius;
  if (r > 1.+.72*pixel) discard;
  vec3 tint = linearRGB(bulbColor);
  vec3 pigment = linearRGB(dye);
  float drive = pow(max(energy,0.),1.65);
  vec4 plate;
  if (r > .85 - pixel) {
    // Fixed subpixel rays resolve the silhouette and the critical angle.
    // Reusing the pattern every frame keeps still bulbs and loop seams stable.
    vec2 a = vec2(.375,.125)*pixel, b = vec2(-.125,.375)*pixel;
    plate = .25*(traceBulb(p+a,tint,pigment,drive) + traceBulb(p-a,tint,pigment,drive)
                + traceBulb(p+b,tint,pigment,drive) + traceBulb(p-b,tint,pigment,drive));
  } else {
    plate = traceBulb(p,tint,pigment,drive);
  }
  if (plate.a < .0001) discard;
  gl_FragColor = vec4(plate.rgb/plate.a,plate.a);
}`

const referenceBrightness = new Map(effectPresets.map((p) => [p.patch.effect, p.patch.brightness]))

export class OrbRenderer {
  private gpu: WebGLRenderer
  private scene = new Scene()
  private camera = new Camera()
  private geometry: InstancedBufferGeometry
  private indices = new InstancedBufferAttribute(new Float32Array(32), 1)
  private power = new InstancedBufferAttribute(new Float32Array(32), 1).setUsage(DynamicDrawUsage)
  private colors = new InstancedBufferAttribute(new Float32Array(32 * 3), 3)
  private pigments = new InstancedBufferAttribute(new Float32Array(32 * 3), 3)
  private balance = -1
  private saturation = -1
  private viewport = new Vector2(1, 1)
  private materials: RawShaderMaterial[]
  private cachedLamps: ReturnType<typeof lamps> = []
  private currentPalette?: Settings['color']
  private background?: Settings['background']
  constructor(canvas: HTMLCanvasElement) {
    this.gpu = new WebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    })
    const plane = new PlaneGeometry(1, 1)
    this.geometry = new InstancedBufferGeometry()
    this.geometry.index = plane.index
    this.geometry.setAttribute('position', plane.getAttribute('position'))
    this.geometry.setAttribute('bulbIndex', this.indices)
    this.geometry.setAttribute('power', this.power)
    this.geometry.setAttribute('tint', this.colors)
    this.geometry.setAttribute('pigment', this.pigments)
    for (let i = 0; i < 32; i++) this.indices.setX(i, i)
    this.materials = [0, 1].map((pass) => {
      const material = new RawShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          pass: { value: pass },
          viewport: { value: this.viewport },
          extent: { value: pass ? 1.12 : 5.5 },
          radius: { value: 1 },
          pitch: { value: 1 },
          count: { value: 1 },
          bloom: { value: 1 },
          frost: { value: 0 },
          flatFinish: { value: 0 },
        },
      })
      const mesh = new Mesh(this.geometry, material)
      mesh.frustumCulled = false
      mesh.renderOrder = pass
      this.scene.add(mesh)
      return material
    })
  }
  resize(w: number, h: number) {
    if (this.viewport.x === w && this.viewport.y === h) return
    this.viewport.set(w, h)
    this.gpu.setSize(w, h, false)
  }
  draw(s: Settings, progress: number, thumbnailPixelRatio?: number) {
    if (this.background !== s.background) {
      this.gpu.setClearColor(backgrounds[s.background].color, s.background === 'checker' ? 0 : 1)
      this.background = s.background
    }
    if (
      this.currentPalette !== s.color ||
      this.cachedLamps.length !== s.count ||
      this.balance !== s.balance ||
      this.saturation !== s.saturation
    ) {
      this.currentPalette = s.color
      this.balance = s.balance
      this.saturation = s.saturation
      this.cachedLamps = lamps(s)
      const patch = s.color.patch
      const colorFor = preparePalette(
        patch.colorRule === 'uniform' ? patch.colors.slice(0, 1) : patch.colors,
        s.balance,
        s.saturation,
      )
      this.cachedLamps.forEach(({ color }, i) => {
        const { tint, dye } = colorFor(color)
        this.colors.setXYZ(i, ...tint)
        this.pigments.setXYZ(i, ...dye)
      })
      this.colors.needsUpdate = true
      this.pigments.needsUpdate = true
    }
    this.geometry.instanceCount = s.count
    const { brightness, effect } = s.mode.patch
    const exposure = brightness / referenceBrightness.get(effect)!
    this.cachedLamps.forEach((b, i) => {
      let level = emission(s, i, b.phase, progress)
      if (s.material === 'flat' && brightness > 0) {
        // The preset cards use a 19% dim level and an opaque, full-colour peak.
        // Custom brightness scales that range in the preview and export alike.
        level = Math.min(1, exposure * (0.19 + (0.81 * level) / brightness))
      }
      this.power.setX(i, b.color === '#000000' ? 0 : level)
    })
    this.power.needsUpdate = true
    const w = this.viewport.x,
      h = this.viewport.y
    const baseRadius = thumbnailPixelRatio
      ? Math.min(w * 0.03, 5.5 * thumbnailPixelRatio)
      : w * 0.02 * s.size
    const basePitch = thumbnailPixelRatio ? 2 * baseRadius + 0.043 * w : w * 0.072 * s.spacing
    const haloExtent = s.material === 'clear' ? 6.6 : s.material === 'flat' ? 4.4 : 5.5
    // Reserve the larger halo for either finish so switching glass never moves a bulb.
    const haloDiameter = 2 * 6.6 * baseRadius
    const fit = thumbnailPixelRatio
      ? 1
      : Math.min(
          1,
          (w * 0.98) / (basePitch * (s.count - 1) + haloDiameter),
          (h * 0.97) / haloDiameter,
        )
    for (const { uniforms } of this.materials) {
      uniforms.count.value = s.count
      uniforms.radius.value = baseRadius * fit
      uniforms.pitch.value = basePitch * fit
      uniforms.bloom.value = s.glow
      uniforms.frost.value = s.material === 'frosted' ? 1 : 0
      uniforms.flatFinish.value = s.material === 'flat' ? 1 : 0
      if (uniforms.pass.value === 0) uniforms.extent.value = haloExtent
    }
    this.gpu.render(this.scene, this.camera)
  }
  dispose() {
    this.geometry.dispose()
    this.materials.forEach((m) => m.dispose())
    this.gpu.dispose()
    this.gpu.forceContextLoss()
  }
}
