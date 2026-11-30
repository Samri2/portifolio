import {
  BufferAttribute, CatmullRomCurve3, DirectionalLight, DoubleSide, Euler, HemisphereLight, Mesh,
  MeshStandardNodeMaterial, PerspectiveCamera, Quaternion, Scene, Shape, ShapeGeometry, Vector3,
} from 'three/webgpu'
import { abs, color, float, fract, mix, smoothstep, uniform, uv } from 'three/tsl'

/**
 * The one bold leaf: it tumbles out of the sakura sky, swoops across the screen and settles
 * exactly where the girl's leaf sits in the first frame of the river film — then fades as the
 * film takes over, so the drawn leaf "becomes" the filmed one.
 *
 * It lives in its own tiny scene, drawn over everything with a cleared depth buffer.
 */

/** Plain-number smoothstep for the CPU side. */
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** A pointed, slightly cupped leaf about 1 unit wide and 2 long, tip at +y. */
function leafGeometry() {
  const s = new Shape()
  s.moveTo(0, -1)
  s.bezierCurveTo(0.42, -0.86, 0.6, -0.2, 0.46, 0.32)
  s.bezierCurveTo(0.34, 0.72, 0.12, 0.96, 0, 1.12)
  s.bezierCurveTo(-0.12, 0.96, -0.34, 0.72, -0.46, 0.32)
  s.bezierCurveTo(-0.6, -0.2, -0.42, -0.86, 0, -1)
  const geo = new ShapeGeometry(s, 24)
  const pos = geo.attributes.position as BufferAttribute
  const uvs = geo.attributes.uv as BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    uvs.setXY(i, x / 1.2 + 0.5, (y + 1) / 2.12)
    // cup across the blade, a soft arch along it
    pos.setZ(i, -x * x * 0.55 + (1 - y * y) * 0.06)
  }
  geo.computeVertexNormals()
  return geo
}

export interface BoldLeaf {
  /** Fit the flight to the screen; call on resize. */
  resize(aspect: number): void
  /** f: 0 = not yet in view, 1 = landed on the river. `time` drives the flutter. */
  update(f: number, time: number): void
  render(renderer: { render(scene: Scene, camera: PerspectiveCamera): void }): void
  readonly visible: boolean
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  dispose(): void
}

/**
 * `landing` is where the filmed leaf sits, in normalised screen coordinates
 * (x, y in -1..1, y up) plus its on-screen width as a fraction of the screen width.
 */
export function createBoldLeaf(landing: { x: number; y: number; width: number }): BoldLeaf {
  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 1, 0.1, 100)
  camera.position.set(0, 0, 10)
  scene.add(new HemisphereLight('#f3fff0', '#2c5b3a', 2.4))
  const sun = new DirectionalLight('#fffbe8', 2.6)
  sun.position.set(4, 8, 6)
  scene.add(sun)

  // a bold, glossy green: deeper at the midrib, lighter toward the edge, with real veins
  const opacity = uniform(1)
  const mat = new MeshStandardNodeMaterial({ side: DoubleSide, transparent: true, roughness: 0.38, metalness: 0 })
  const u = uv().x
  const v = uv().y
  const across = abs(u.sub(0.5)).mul(2) // 0 at the midrib, 1 at the edge
  const base = mix(color('#2f7a24'), color('#86c94a'), across.pow(0.8))
  const rib = smoothstep(0, 0.022, abs(u.sub(0.5))).oneMinus()
  // side veins: chevrons climbing toward the tip
  const chevron = fract(v.mul(9).sub(across.mul(1.6)))
  const vein = smoothstep(0, 0.06, abs(chevron.sub(0.5))).oneMinus()
    .mul(smoothstep(0.02, 0.1, across)).mul(smoothstep(0.75, 1, across).oneMinus())
  mat.colorNode = mix(mix(base, color('#d9f2a2'), rib.mul(0.9)), color('#b7e07a'), vein.mul(0.45))
  mat.emissiveNode = color('#0d2a0a').mul(float(0.6))
  mat.opacityNode = opacity

  const leaf = new Mesh(leafGeometry(), mat)
  leaf.renderOrder = 10
  scene.add(leaf)

  let curve = new CatmullRomCurve3([])
  let landScale = 1
  const landQuat = new Quaternion().setFromEuler(new Euler(-1.05, 0, Math.PI)) // lying flat, tip toward the viewer
  const spinQuat = new Quaternion()
  const e = new Euler()
  const p = new Vector3()
  let shown = false

  return {
    scene,
    camera,
    get visible() {
      return shown
    },
    resize(aspect) {
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z
      const halfW = halfH * aspect
      // in from the top right, a swoop across to the left, back over the middle, down onto the water
      curve = new CatmullRomCurve3([
        new Vector3(halfW * 1.25, halfH * 1.2, -2),
        new Vector3(halfW * 0.45, halfH * 0.7, 0),
        new Vector3(-halfW * 0.4, halfH * 0.32, 1),
        new Vector3(-halfW * 0.1, -halfH * 0.05, 1.5),
        new Vector3(halfW * 0.12, halfH * (landing.y + 0.18), 0.5),
        new Vector3(halfW * landing.x, halfH * landing.y, 0),
      ], false, 'centripetal')
      landScale = (halfW * 2 * landing.width) / 1.2 // geometry is ~1.2 wide at its widest
    },
    update(f, time) {
      shown = f > 0 && f < 1
      leaf.visible = shown
      if (!shown) return
      const k = f * f * (3 - 2 * f)
      curve.getPointAt(k, p)
      // flutter side to side while airborne, calming as it lands
      const air = 1 - sstep(0.7, 1, f)
      p.x += Math.sin(f * Math.PI * 7 + time * 1.5) * 0.35 * air
      leaf.position.copy(p)
      leaf.scale.setScalar(landScale * (0.38 + 0.62 * k))
      // tumble while falling, then slerp into the lying-on-water pose
      e.set(Math.sin(f * 9 + time * 0.8) * 1.4 * air + 0.4, f * 6.5 + Math.sin(time * 1.1) * 0.3 * air, Math.cos(f * 7) * 0.9 * air)
      spinQuat.setFromEuler(e)
      leaf.quaternion.copy(spinQuat).slerp(landQuat, sstep(0.62, 0.97, f))
      // fade only at the very end, when the filmed leaf is underneath it
      opacity.value = 1 - sstep(0.9, 1, f)
    },
    render(renderer) {
      if (shown) renderer.render(scene, camera)
    },
    dispose() {
      leaf.geometry.dispose()
      mat.dispose()
    },
  }
}
