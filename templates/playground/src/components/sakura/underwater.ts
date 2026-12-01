import {
  AdditiveBlending, AnimationMixer, Box3, BoxGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, FogExp2, Group,
  HemisphereLight, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial,
  MeshStandardNodeMaterial, Object3D, PerspectiveCamera, PlaneGeometry, Quaternion, Ray, Scene,
  SphereGeometry, Vector2, Vector3,
} from 'three/webgpu'
import type { BufferAttribute, BufferGeometry, Material, Texture, WebGPURenderer } from 'three/webgpu'
import {
  abs, color, float, instanceIndex, mix, positionGeometry, positionLocal, positionWorld, sin, smoothstep, time, uniform, uv, vec3,
} from 'three/tsl'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { createText, wipe } from 'lettra/three'
import type { MSDFFont } from 'lettra'

/**
 * Aquamarine Haven — the dive after the river, built in the spirit of Deepak_Sharma's
 * "Aquamarine Haven (Under water)" on Sketchfab: sunlit shallows, light shafts, kelp,
 * coral and rock, a school of fish and rising bubbles. The camera glides through it with
 * scroll while the skills drift by as Lettra type. The pointer stirs the bubbles; a click
 * releases a burst.
 */

export const SKILLS = [
  { name: 'React.js & frontend architecture', level: 90 },
  { name: 'UI/UX in Figma', level: 90 },
  { name: 'API testing & Git', level: 90 },
  { name: 'Node.js & PostgreSQL', level: 85 },
  { name: 'Application security & OWASP', level: 80 },
]

export const PROJECTS = [
  { title: 'Bank Dept. Document Sharing', kind: 'Fullstack', status: 'Deployed', text: 'A secure PERN-stack platform for internal\nbank document management.' },
  { title: 'Live Exchange Rate', kind: 'Frontend', status: 'Deployed', text: 'Real-time currency tracking with React\nand Tailwind CSS, on Vercel.' },
  { title: 'Internship & Career Management', kind: 'Fullstack', status: 'Deployed', text: 'A university and industry linkage system,\nbuilt with PHP and SQL.' },
  { title: 'Language Text-to-Speech', kind: 'Frontend', status: 'In progress', text: 'Natural, multi-language speech\nwith speed control.' },
  { title: 'Agricultural Web Portal', kind: 'Fullstack', status: 'In progress', text: 'A data platform for agricultural\ntracking and reporting.' },
]

const FOG = '#167f93'
const CAM_START = 14
const CAM_END = -262
const SKILL_Z = SKILLS.map((_, i) => -18 - i * 22)
const PROJECTS_HEAD_Z = -130
const PROJECT_Z = PROJECTS.map((_, i) => -152 - i * 24)
const TABLET_W = 3.5
const TABLET_H = 2.05

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Deterministic random so the reef is the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

export interface Underwater {
  scene: Scene
  camera: PerspectiveCamera
  resize(aspect: number): void
  /** d: dive progress 0..1. ndc: pointer in -1..1 or null when away. */
  update(d: number, dt: number, elapsed: number, ndc: Vector2 | null, reduced: boolean): void
  /** A burst of bubbles where the pointer is. */
  burst(ndc: Vector2): void
  warmup(renderer: WebGPURenderer): Promise<void>
  dispose(): void
}

export function createUnderwater(fonts: { serif: MSDFFont; serifMap: Texture; mono: MSDFFont; monoMap: Texture }): Underwater {
  const rand = rng(7)
  const scene = new Scene()
  scene.fog = new FogExp2(FOG, 0.03)
  const camera = new PerspectiveCamera(48, 1, 0.1, 400)
  camera.position.set(0, 1.2, CAM_START)
  scene.add(camera)
  scene.add(new HemisphereLight('#b9fbff', '#0b3f52', 2.2))
  const sun = new DirectionalLight('#e8fffb', 2.4)
  sun.position.set(-4, 20, 6)
  scene.add(sun)
  const disposables: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x)

  // ── water backdrop glued to the camera: bright toward the surface, deep below
  const bgMat = keep(new MeshBasicNodeMaterial({ depthWrite: false, fog: false }))
  bgMat.colorNode = mix(color('#06324f'), color('#6fe6df'), smoothstep(0.15, 1.0, uv().y))
  const bg = new Mesh(keep(new PlaneGeometry(1, 1)), bgMat)
  bg.position.z = -300
  bg.renderOrder = -1
  camera.add(bg)

  // ── sea floor: rolling sand with moving caustic light
  const floorGeo = keep(new PlaneGeometry(90, 360, 90, 360))
  floorGeo.rotateX(-Math.PI / 2)
  const floorMat = keep(new MeshBasicNodeMaterial())
  const fx = positionLocal.x
  const fz = positionLocal.z
  const dunes = sin(fx.mul(0.21)).mul(0.6).add(sin(fz.mul(0.13).add(fx.mul(0.07))).mul(0.8)).add(sin(fx.mul(0.6).add(fz.mul(0.5))).mul(0.12))
  // the floor rises toward the banks so the glide reads as a channel through the reef
  const banks = abs(fx).mul(0.11).pow(2)
  floorMat.positionNode = positionLocal.add(vec3(0, dunes.add(banks), 0))
  const wx = positionWorld.x
  const wz = positionWorld.z
  const caustic = sin(wx.mul(1.3).add(time.mul(1.1))).mul(sin(wz.mul(1.1).sub(time.mul(0.9))))
    .add(sin(wx.add(wz).mul(0.9).add(time.mul(1.4)))).mul(0.5).max(0).pow(3)
  floorMat.colorNode = mix(color('#b8b08a'), color('#e9e0b8'), dunes.mul(0.25).add(0.5).clamp(0, 1)).add(vec3(caustic.mul(0.55)))
  const floor = new Mesh(floorGeo, floorMat)
  floor.position.set(0, -3.2, -140)
  scene.add(floor)

  // ── light shafts from the surface
  const rayMat = keep(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false }))
  const across = abs(uv().x.sub(0.5)).mul(2)
  rayMat.colorNode = color('#c9fff8')
  rayMat.opacityNode = smoothstep(0, 0.7, uv().y).mul(across.oneMinus().pow(2)).mul(sin(time.mul(0.6).add(instanceIndex.toFloat().mul(1.7))).mul(0.04).add(0.11))
  const rays = new InstancedMesh(keep(new PlaneGeometry(2.6, 34)), rayMat, 40)
  rays.frustumCulled = false
  const o = new Object3D()
  for (let i = 0; i < rays.count; i++) {
    o.position.set((rand() - 0.5) * 34, 12, 10 - rand() * 300)
    o.rotation.set(0, rand() * Math.PI, -0.32 + (rand() - 0.5) * 0.2)
    o.scale.set(0.6 + rand() * 1.4, 1, 1)
    o.updateMatrix()
    rays.setMatrixAt(i, o.matrix)
  }
  scene.add(rays)

  // ── rocks: jittered, flat-shaded boulders lining the channel
  const rockGeo = keep(new IcosahedronGeometry(1, 1))
  {
    const p = rockGeo.attributes.position as BufferAttribute
    const r2 = rng(3)
    const seen = new Map<string, number>()
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
      const s = seen.get(k) ?? 0.8 + r2() * 0.4
      seen.set(k, s)
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.75, p.getZ(i) * s)
    }
    rockGeo.computeVertexNormals()
  }
  const rockMat = keep(new MeshStandardNodeMaterial({ flatShading: true, roughness: 0.95 }))
  rockMat.colorNode = mix(color('#2c5560'), color('#5e8c7f'), smoothstep(-0.4, 0.9, positionGeometry.y))
  const rocks = new InstancedMesh(rockGeo, rockMat, 130)
  for (let i = 0; i < rocks.count; i++) {
    const side = i % 2 ? 1 : -1
    const x = side * (4 + rand() * 13)
    o.position.set(x, -3 + rand() * 0.6 + Math.abs(x) * 0.08, 12 - rand() * 310)
    o.rotation.set(rand() * 3, rand() * 3, rand() * 3)
    const s = 0.8 + rand() * 2.6
    o.scale.set(s * (0.8 + rand() * 0.6), s, s * (0.8 + rand() * 0.6))
    o.updateMatrix()
    rocks.setMatrixAt(i, o.matrix)
  }
  scene.add(rocks)

  // ── coral: clumps of branching tubes and fans in reef colours
  const coralGeo = keep(new CylinderGeometry(0.05, 0.13, 1, 6))
  coralGeo.translate(0, 0.5, 0)
  const coralMat = keep(new MeshStandardNodeMaterial({ roughness: 0.6 }))
  coralMat.emissiveNode = color('#2a0f1c').mul(float(0.5))
  const coral = new InstancedMesh(coralGeo, coralMat, 760)
  const reef = ['#ff7a9a', '#ffb070', '#c38cff', '#ff5f6d', '#ffd36b', '#7af0c8']
  const cc = new Color()
  for (let i = 0, clump = 0; i < coral.count; clump++) {
    const side = clump % 2 ? 1 : -1
    const cx = side * (2.6 + rand() * 9)
    const cz = 10 - rand() * 305
    const hue = reef[Math.floor(rand() * reef.length)]
    const n = 6 + Math.floor(rand() * 10)
    for (let k = 0; k < n && i < coral.count; k++, i++) {
      o.position.set(cx + (rand() - 0.5) * 1.4, -3 + Math.abs(cx) * 0.06, cz + (rand() - 0.5) * 1.4)
      o.rotation.set((rand() - 0.5) * 0.9, rand() * 3, (rand() - 0.5) * 0.9)
      const h = 0.6 + rand() * 1.8
      o.scale.set(1 + rand(), h, 1 + rand())
      o.updateMatrix()
      coral.setMatrixAt(i, o.matrix)
      coral.setColorAt(i, cc.set(hue).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.1))
    }
  }
  scene.add(coral)

  // ── kelp: tall ribbons swaying in the current
  const kelpGeo = keep(new PlaneGeometry(0.45, 7, 1, 14))
  kelpGeo.translate(0, 3.5, 0)
  const kelpMat = keep(new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.7 }))
  const ky = positionGeometry.y
  const phase = instanceIndex.toFloat().mul(1.37)
  kelpMat.positionNode = positionLocal.add(vec3(
    sin(time.mul(1.1).add(ky.mul(0.55)).add(phase)).mul(ky.mul(0.09)),
    0,
    sin(time.mul(0.8).add(ky.mul(0.4)).add(phase.mul(0.7))).mul(ky.mul(0.05)),
  ))
  kelpMat.colorNode = mix(color('#1f6b3a'), color('#8fd65a'), ky.div(7))
  const kelp = new InstancedMesh(kelpGeo, kelpMat, 300)
  for (let i = 0; i < kelp.count; i++) {
    const side = i % 2 ? 1 : -1
    const x = side * (3.2 + rand() * 12)
    o.position.set(x, -3.1 + Math.abs(x) * 0.07, 12 - rand() * 308)
    o.rotation.set(0, rand() * Math.PI, 0)
    o.scale.set(1, 0.6 + rand() * 1.1, 1)
    o.updateMatrix()
    kelp.setMatrixAt(i, o.matrix)
  }
  scene.add(kelp)

  // ── fish: loaded from /sakura/animated_swimming_tropical_fish_school_loop.glb
  const fishCount = 5
  const fishPalette = ['#ff9e6d', '#6ee7ff', '#ffd966', '#ff7eb3', '#8ef5c8']
  const fishData = Array.from({ length: fishCount }, (_, i) => {
    const z0 = -8 - (i / fishCount) * 250 + (rand() - 0.5) * 6
    const home = new Vector3((rand() - 0.5) * 9, 0.8 + rand() * 3.2, z0)
    const phase = rand() * Math.PI * 2
    const pos = new Vector3(
      home.x + Math.sin(phase) * 3,
      home.y + Math.cos(phase) * 0.7,
      home.z + Math.cos(phase) * 3,
    )
    return {
      home,
      pos,
      vel: new Vector3(rand() - 0.5, (rand() - 0.5) * 0.2, rand() - 0.5).normalize().multiplyScalar(0.8),
      quat: new Quaternion(),
      radius: 5.0 + rand() * 4.5,
      speed: 0.2 + rand() * 0.2,
      dir: rand() < 0.5 ? 1 : -1,
      phase,
      size: 0.8 + rand() * 0.35,
      tint: new Color(fishPalette[i % fishPalette.length]),
      group: null as Group | null,
      mixer: null as AnimationMixer | null,
    }
  })

  let isDisposed = false
  const fishGeos: BufferGeometry[] = []
  const fishMats: Material[] = []
  const fishTexs: Texture[] = []
  new GLTFLoader().loadAsync('/sakura/animated_swimming_tropical_fish_school_loop.glb').then((gltf) => {
    if (isDisposed) return
    gltf.scene.updateMatrixWorld(true)
    const box = new Box3().setFromObject(gltf.scene)
    const center = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    const norm = 6.5 / Math.max(size.x, size.y, size.z, 1e-4)

    const toNodeMat = (src: Material, tint: Color) => {
      const std = src as Material & {
        map?: Texture | null
        emissiveMap?: Texture | null
        normalMap?: Texture | null
        aoMap?: Texture | null
        color?: Color
        emissive?: Color
        roughness?: number
        metalness?: number
      }
      const baseCol = (std.color ? std.color.clone() : new Color('#ffffff')).lerp(tint, 0.65)
      const emCol = tint.clone().multiplyScalar(0.22)
      const nm = new MeshStandardNodeMaterial({
        color: baseCol,
        map: std.map ?? null,
        emissive: emCol,
        emissiveMap: std.emissiveMap ?? null,
        normalMap: std.normalMap ?? null,
        aoMap: std.aoMap ?? null,
        roughness: std.roughness ?? 0.4,
        metalness: std.metalness ?? 0.1,
        side: DoubleSide,
      })
      for (const tx of [std.map, std.emissiveMap, std.normalMap, std.aoMap]) {
        if (tx && !fishTexs.includes(tx)) fishTexs.push(tx)
      }
      fishMats.push(nm)
      return nm
    }

    // collect original materials & geometries once before cloning
    const srcMats = new Map<Mesh, Material | Material[]>()
    gltf.scene.traverse((obj) => {
      const m = obj as Mesh
      if (!m.isMesh) return
      fishGeos.push(m.geometry)
      m.frustumCulled = false
      srcMats.set(m, m.material)
    })

    const clip = gltf.animations[0]
    for (let i = 0; i < fishCount; i++) {
      const f = fishData[i]
      // tint materials per formation so each group has vibrant tropical color
      gltf.scene.traverse((obj) => {
        const m = obj as Mesh
        const orig = srcMats.get(m)
        if (!m.isMesh || !orig) return
        m.material = Array.isArray(orig) ? orig.map((om) => toNodeMat(om, f.tint)) : toNodeMat(orig, f.tint)
      })
      const wrapper = new Group()
      const clone = SkeletonUtils.clone(gltf.scene)
      clone.scale.setScalar(norm)
      clone.position.set(-center.x * norm, -center.y * norm, -center.z * norm)
      wrapper.add(clone)
      wrapper.position.copy(f.pos)
      wrapper.scale.setScalar(f.size)
      scene.add(wrapper)
      f.group = wrapper

      if (clip) {
        const mixer = new AnimationMixer(clone)
        const action = mixer.clipAction(clip)
        action.timeScale = 0.8 + rand() * 0.4
        action.play()
        mixer.update(rand() * clip.duration)
        f.mixer = mixer
      }
    }
  }).catch((err) => {
    console.warn('[sakura] animated_swimming_tropical_fish_school_loop.glb failed to load', err)
  })

  // ── bubbles: rise, wobble, part around the pointer; a click releases a burst
  const BUBBLES = 420
  const bubbleMat = keep(new MeshStandardNodeMaterial({ transparent: true, roughness: 0.1, metalness: 0, depthWrite: false }))
  bubbleMat.colorNode = color('#e9ffff')
  bubbleMat.emissiveNode = color('#7fe7ef').mul(float(0.35))
  bubbleMat.opacityNode = float(0.55)
  const bubbles = new InstancedMesh(keep(new SphereGeometry(1, 10, 8)), bubbleMat, BUBBLES)
  bubbles.frustumCulled = false
  const BP = new Float32Array(BUBBLES * 3)
  const BV = new Float32Array(BUBBLES * 3)
  const BS = new Float32Array(BUBBLES)
  const spawn = (i: number, cz: number, y = -3 + rand() * 10) => {
    BP[i * 3] = (rand() - 0.5) * 20
    BP[i * 3 + 1] = y
    BP[i * 3 + 2] = cz - rand() * 40
    BV[i * 3] = 0
    BV[i * 3 + 1] = 0.6 + rand() * 0.8
    BV[i * 3 + 2] = 0
    BS[i] = 0.03 + rand() * 0.09
  }
  for (let i = 0; i < BUBBLES; i++) spawn(i, CAM_START)
  scene.add(bubbles)

  // ── the skills, drifting by as Lettra type with a glowing level bar beneath each
  const heading = createText({
    font: fonts.serif, map: fonts.serifMap, text: 'What I\nwork with', layout: { align: 'center' },
    geometry: { anchor: 'ink-center' }, material: { fill: '#f2fffd', effect: wipe({ band: 0.35 }) },
  })
  heading.mesh.position.set(0, 2.2, 0)
  const kicker = createText({
    font: fonts.mono, map: fonts.monoMap, text: 'BELOW THE SURFACE', layout: { align: 'center' },
    geometry: { anchor: 'ink-center' }, material: { fill: '#bdfaf2', effect: wipe({ band: 0.35 }) },
  })
  kicker.mesh.position.set(0, 4.3, 0)
  const barGeo = keep(new BoxGeometry(1, 0.06, 0.06))
  barGeo.translate(0.5, 0, 0)
  const items = SKILLS.map((s, i) => {
    const side = i % 2 ? 1 : -1
    const name = createText({
      font: fonts.serif, map: fonts.serifMap, text: s.name, layout: { align: 'left' },
      geometry: { anchor: 'baseline-left' }, material: { fill: '#f2fffd', effect: wipe({ band: 0.35 }) },
    })
    const pct = createText({
      font: fonts.mono, map: fonts.monoMap, text: `${s.level}%`, layout: { align: 'left' },
      geometry: { anchor: 'baseline-left' }, material: { fill: '#9ff5e6', effect: wipe({ band: 0.35 }) },
    })
    const fill = uniform(0)
    const barMat = keep(new MeshBasicNodeMaterial({ transparent: true, fog: false }))
    barMat.colorNode = mix(color('#ff9dbb'), color('#7af0e0'), uv().x)
    barMat.opacityNode = fill
    const track = new Mesh(barGeo, barMat)
    return { s, side, name, pct, track, fill, z: SKILL_Z[i] }
  })
  // ── the projects: glass tablets standing in the reef, each set in Lettra and lit from within
  const projHead = createText({
    font: fonts.serif, map: fonts.serifMap, text: 'Things I’ve\nbuilt', layout: { align: 'center' },
    geometry: { anchor: 'ink-center' }, material: { fill: '#f2fffd', effect: wipe({ band: 0.35 }) },
  })
  const projKicker = createText({
    font: fonts.mono, map: fonts.monoMap, text: 'PROJECTS', layout: { align: 'center' },
    geometry: { anchor: 'ink-center' }, material: { fill: '#bdfaf2', effect: wipe({ band: 0.35 }) },
  })
  projHead.mesh.position.set(0, 2.2, PROJECTS_HEAD_Z)
  projKicker.mesh.position.set(0, 4.3, PROJECTS_HEAD_Z)
  const tabletGeo = keep(new PlaneGeometry(TABLET_W, TABLET_H))
  const tablets = PROJECTS.map((pr, i) => {
    const group = new Group()
    const glow = uniform(0)
    const glassMat = keep(new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }))
    // frosted aqua glass, brighter at the rim, with a soft inner light
    const rim = smoothstep(0.38, 0.5, abs(uv().x.sub(0.5)).max(abs(uv().y.sub(0.5))))
    glassMat.colorNode = mix(color('#0d5c6c'), color('#bffcf4'), rim.mul(0.7).add(uv().y.mul(0.15)))
    glassMat.opacityNode = rim.mul(0.5).add(0.55).mul(glow)
    const glass = new Mesh(tabletGeo, glassMat)
    glass.renderOrder = 1
    group.add(glass)
    const line = (font: MSDFFont, map: Texture, text: string, fill: string) => {
      const t = createText({
        font, map, text, layout: { align: 'left' }, geometry: { anchor: 'baseline-left' },
        material: { fill, effect: wipe({ band: 0.35 }) },
      })
      t.mesh.renderOrder = 2
      group.add(t.mesh)
      return t
    }
    const deployed = pr.status === 'Deployed'
    const tag = line(fonts.mono, fonts.monoMap, `${pr.kind} - ${pr.status}`.toUpperCase(), deployed ? '#8ff7c8' : '#ffb3c9')
    const title = line(fonts.serif, fonts.serifMap, pr.title, '#f4fffd')
    const body = line(fonts.serif, fonts.serifMap, pr.text, '#cdeff0')
    const pad = 0.28
    const inner = TABLET_W - pad * 2
    const fit = (t: typeof tag, size: number) => {
      const w = t.layout.width / t.layout.metrics.fontSize
      t.mesh.scale.setScalar(Math.min(size, inner / Math.max(w, 1e-3)))
      return t.mesh.scale.x
    }
    const left = -TABLET_W / 2 + pad
    let y = TABLET_H / 2 - pad - 0.1
    fit(tag, 0.12)
    tag.mesh.position.set(left, y, 0.02)
    y -= 0.5
    const ts = fit(title, 0.32)
    title.mesh.position.set(left, y, 0.02)
    y -= ts * 0.6 + 0.3
    fit(body, 0.17)
    body.mesh.position.set(left, y, 0.02)
    scene.add(group)
    const side = i % 2 ? 1 : -1
    return { group, glow, texts: [tag, title, body], side, z: PROJECT_Z[i], phase: i * 1.9 }
  })

  const texts = [heading, kicker, ...items.flatMap((it) => [it.name, it.pct]), projHead, projKicker, ...tablets.flatMap((t) => t.texts)]
  const onTablets = new Set(tablets.flatMap((t) => t.texts))
  for (const t of texts) {
    if (!onTablets.has(t)) scene.add(t.mesh) // tablet lines stay parented to their tablet
    ;(t.mesh.material as Material & { fog: boolean }).fog = false // the type stays crisp through the haze
  }
  for (const it of items) scene.add(it.track)

  let aspect = 1
  const layoutText = () => {
    const narrow = aspect < 0.7
    const tablet = aspect >= 0.7 && aspect < 1.05
    const size = narrow ? 0.56 : tablet ? 0.8 : 1
    heading.mesh.scale.setScalar(1.6 * size)
    projHead.mesh.scale.setScalar(1.6 * size)
    projKicker.mesh.scale.setScalar(0.28 * size)
    const tabletScale = narrow ? 0.52 : tablet ? 0.76 : 1
    for (const tb of tablets) tb.group.scale.setScalar(tabletScale)
    kicker.mesh.scale.setScalar(0.28 * size)
    const maxSkillW = aspect < 1.05 ? Math.max(1.8, aspect * 5.2) : Infinity
    for (const it of items) {
      const em = it.name.layout.metrics.fontSize
      const rawW = it.name.layout.width / em
      const nameScale = Math.min(0.42 * size, maxSkillW / Math.max(rawW, 1e-3))
      const width = rawW * nameScale
      const x0 = aspect < 1.0 ? -width / 2 : it.side < 0 ? -0.5 - width : 0.5
      const y = 0.6 + (it.side < 0 ? 0.3 : -0.2)
      it.name.mesh.scale.setScalar(nameScale)
      it.name.mesh.position.set(x0, y, it.z)
      it.pct.mesh.scale.setScalar(0.3 * size)
      it.pct.mesh.position.set(x0, y + 0.55 * size, it.z)
      it.track.position.set(x0, y - 0.35 * size, it.z)
      it.track.scale.set((width * it.s.level) / 100, size, 1)
    }
  }

  const o2 = new Object3D()
  const ray = new Ray()
  const p = new Vector3()
  const c = new Vector3()
  const away = new Vector3()
  const look = new Vector3()
  const target = new Vector3()
  const desired = new Vector3()
  const lookAt = new Vector3()
  const sway = new Vector2()
  let pointerOn = false

  for (const f of fishData) {
    o2.position.copy(f.pos)
    o2.lookAt(lookAt.copy(f.pos).add(f.vel))
    f.quat.copy(o2.quaternion)
  }

  const camZ = (d: number) => CAM_START + (CAM_END - CAM_START) * sstep(0, 1, d)

  return {
    scene,
    camera,
    resize(a) {
      aspect = a
      camera.aspect = a
      camera.updateProjectionMatrix()
      const fh = 2 * Math.tan((camera.fov * Math.PI) / 360) * 300
      bg.scale.set(fh * a, fh, 1)
      layoutText()
    },
    update(d, dt, elapsed, ndc, reduced) {
      // glide down the channel, swaying gently, leaning toward the pointer
      const z = camZ(d)
      if (ndc && !reduced) sway.lerp(ndc, Math.min(1, dt * 2))
      else sway.lerp(new Vector2(), Math.min(1, dt * 2))
      const drift = reduced ? 0 : Math.sin(elapsed * 0.35) * 0.35
      camera.position.set(drift + sway.x * 0.8, 1.2 + Math.sin(elapsed * 0.5) * 0.15 + sway.y * 0.4, z)
      look.set(sway.x * 1.5, 0.8 + sway.y * 0.6, z - 14)
      camera.lookAt(look)

      // pointer ray (shared by fish & bubbles)
      pointerOn = !!ndc
      if (ndc) {
        ray.origin.copy(camera.position)
        ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize()
      }

      // fish: each swims independently along its own roaming path, keeps distance from others, and reacts to the cursor
      const t = reduced ? 0 : elapsed
      const fstep = reduced ? 0 : Math.min(dt, 0.05)
      for (let i = 0; i < fishCount; i++) {
        const f = fishData[i]
        const a = t * f.speed * f.dir + f.phase
        target.set(
          f.home.x + Math.sin(a) * f.radius,
          f.home.y + Math.sin(a * 1.3 + f.phase) * 1.1,
          f.home.z + Math.cos(a * 0.7 + f.phase) * f.radius,
        )
        desired.subVectors(target, f.pos)
        const dist = desired.length()
        desired.multiplyScalar(dist > 1e-4 ? Math.min(1.8, dist * 0.7) / dist : 0)

        // gentle separation so fish don't clump together
        for (let j = 0; j < fishCount; j++) {
          if (i === j) continue
          away.subVectors(f.pos, fishData[j].pos)
          const d2 = away.lengthSq()
          if (d2 > 1e-5 && d2 < 6.25) {
            const sep = (1 - Math.sqrt(d2) / 2.5) * 1.8
            desired.addScaledVector(away.normalize(), sep)
          }
        }

        // cursor awareness: fish near the pointer ray notice it and dart around it
        let steerRate = 1.1
        if (pointerOn && !reduced) {
          ray.closestPointToPoint(f.pos, c)
          away.subVectors(f.pos, c)
          const dd = away.length()
          if (dd < 5.0 && dd > 1e-4) {
            const flee = (1 - dd / 5.0) * 6.5
            desired.addScaledVector(away.divideScalar(dd), flee)
            steerRate = 3.5
          }
        }

        f.vel.lerp(desired, Math.min(1, fstep * steerRate))
        f.pos.addScaledVector(f.vel, fstep)
        if (f.vel.lengthSq() > 1e-5) {
          o2.position.copy(f.pos)
          o2.lookAt(lookAt.copy(f.pos).add(f.vel))
          f.quat.slerp(o2.quaternion, Math.min(1, fstep * 4))
        }
        if (f.group) {
          f.group.position.copy(f.pos)
          f.group.quaternion.copy(f.quat)
        }
        if (f.mixer && !reduced) f.mixer.update(fstep)
      }

      // bubbles
      const step = reduced ? dt * 0.3 : dt
      for (let i = 0; i < BUBBLES; i++) {
        const ix = i * 3
        BV[ix + 1] += (0.9 - BV[ix + 1]) * Math.min(1, step * 0.8)
        BV[ix] *= 1 - Math.min(1, step * 1.5)
        BV[ix + 2] *= 1 - Math.min(1, step * 1.5)
        if (pointerOn && !reduced) {
          p.set(BP[ix], BP[ix + 1], BP[ix + 2])
          ray.closestPointToPoint(p, c)
          away.subVectors(p, c)
          const dd = away.length()
          if (dd < 1.6 && dd > 1e-4) {
            const k = (1 - dd / 1.6) ** 2 * step * 26
            BV[ix] += (away.x / dd) * k
            BV[ix + 1] += (away.y / dd) * k
            BV[ix + 2] += (away.z / dd) * k
          }
        }
        BP[ix] += (BV[ix] + Math.sin(elapsed * 2 + i) * 0.15) * step
        BP[ix + 1] += BV[ix + 1] * step
        BP[ix + 2] += BV[ix + 2] * step
        // recycle bubbles that reach the surface or fall behind the camera
        if (BP[ix + 1] > 9 || BP[ix + 2] > z + 4) spawn(i, z - 2, -3.2)
        o2.position.set(BP[ix], BP[ix + 1], BP[ix + 2])
        o2.rotation.set(0, 0, 0)
        o2.scale.setScalar(BS[i])
        o2.updateMatrix()
        bubbles.setMatrixAt(i, o2.matrix)
      }
      bubbles.instanceMatrix.needsUpdate = true

      // type: written in as the glide brings it close, consumed once behind
      const intro = reduced ? 1 : sstep(0.02, 0.1, d)
      heading.uniforms.wipeIn.value = kicker.uniforms.wipeIn.value = intro
      heading.uniforms.wipeOut.value = kicker.uniforms.wipeOut.value = reduced ? 0 : sstep(-2, 2, -(z - 6))
      // projects heading, then the tablets: written in on approach, gone once alongside
      const headAhead = z - PROJECTS_HEAD_Z
      projHead.uniforms.wipeIn.value = projKicker.uniforms.wipeIn.value = reduced ? 1 : sstep(30, 16, headAhead)
      projHead.uniforms.wipeOut.value = projKicker.uniforms.wipeOut.value = reduced ? 0 : sstep(9, 4, headAhead)
      for (const tb of tablets) {
        const ahead = z - tb.z
        const near = aspect < 1.0 ? 0 : tb.side * 1.95
        const bob = reduced ? 0 : Math.sin(elapsed * 0.6 + tb.phase) * 0.08
        tb.group.position.set(near, 1.1 + bob, tb.z)
        // turned toward the channel so it reads as you approach
        tb.group.rotation.set(0, aspect < 1.0 ? 0 : -tb.side * 0.32, reduced ? 0 : Math.sin(elapsed * 0.4 + tb.phase) * 0.015)
        const show = reduced ? 1 : sstep(44, 26, ahead)
        const gone = reduced ? 0 : sstep(6, 2, ahead)
        tb.glow.value = show * (1 - gone)
        tb.group.visible = ahead > -2 && ahead < 60
        for (const t of tb.texts) {
          t.uniforms.wipeIn.value = show
          t.uniforms.wipeOut.value = gone
        }
      }
      for (const it of items) {
        const ahead = z - it.z
        const show = reduced ? 1 : sstep(26, 12, ahead)
        it.name.uniforms.wipeIn.value = show
        it.pct.uniforms.wipeIn.value = show
        it.name.uniforms.wipeOut.value = it.pct.uniforms.wipeOut.value = reduced ? 0 : sstep(6, 2.5, ahead)
        it.fill.value = reduced ? 1 : sstep(18, 9, ahead) * (1 - sstep(6, 2.5, ahead))
      }
    },
    burst(ndc) {
      ray.origin.copy(camera.position)
      ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize()
      ray.at(9, p)
      for (let n = 0; n < 60; n++) {
        const i = Math.floor(rand() * BUBBLES)
        BP[i * 3] = p.x + (rand() - 0.5) * 0.6
        BP[i * 3 + 1] = p.y + (rand() - 0.5) * 0.6
        BP[i * 3 + 2] = p.z + (rand() - 0.5) * 0.6
        BV[i * 3] = (rand() - 0.5) * 3
        BV[i * 3 + 1] = 1.5 + rand() * 2.5
        BV[i * 3 + 2] = (rand() - 0.5) * 3
        BS[i] = 0.04 + rand() * 0.1
      }
    },
    async warmup(renderer) {
      for (const t of texts) await t.warmup(renderer, camera, scene)
      await renderer.compileAsync(scene, camera)
    },
    dispose() {
      isDisposed = true
      for (const t of texts) {
        t.mesh.removeFromParent()
        t.dispose({ map: false })
      }
      for (const x of disposables) x.dispose()
      for (const f of fishData) {
        if (f.mixer) f.mixer.stopAllAction()
        if (f.group) f.group.removeFromParent()
      }
      for (const g of fishGeos) g.dispose()
      for (const m of fishMats) m.dispose()
      for (const tx of fishTexs) tx.dispose()
      for (const m of [rays, rocks, coral, kelp, bubbles]) m.dispose()
      for (const tb of tablets) tb.group.removeFromParent()
    },
  }
}
