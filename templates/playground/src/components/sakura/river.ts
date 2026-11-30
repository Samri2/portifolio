import {
  DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PerspectiveCamera,
  MirroredRepeatWrapping, PlaneGeometry, Scene, SRGBColorSpace, VideoTexture,
} from 'three/webgpu'
import type { Texture, WebGPURenderer } from 'three/webgpu'
import { color, float, mix, positionLocal, sin, smoothstep, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl'
import { createText, wipe } from 'lettra/three'
import type { MSDFFont } from 'lettra'

/**
 * The river: a girl riding a leaf down a canyon, scrubbed by scroll so she only moves while
 * you do. The chapters of the journey float down the water toward the viewer on paper
 * sheets set in Lettra — each one writes itself in as it drifts close, then slips past.
 */

export const RIVER_VIDEO = '/sakura/river.mp4'
const VIDEO_ASPECT = 1280 / 648 // landscape film, watermark strip cropped off the bottom
/** Vertical framing centre (uv, y up): the girl, her leaf, and some canyon above. */
const CROP_Y = 0.5
/** On wide screens show at least this much of the film's height; the sides beyond it are a blurred fill. */
const MIN_SPAN_V = 0.66

/** Visible film window for a screen shape: v-span, u-span (may exceed 1) and v centre. */
function frame(screenAspect: number) {
  const spanV = Math.min(1, Math.max(VIDEO_ASPECT / screenAspect, MIN_SPAN_V))
  const spanU = (screenAspect * spanV) / VIDEO_ASPECT
  const cy = Math.min(Math.max(CROP_Y, spanV / 2), 1 - spanV / 2)
  return { spanV, spanU, cy }
}

/** Where her leaf sits in the first frame, in normalised screen coords — the bold leaf lands here. */
export function riverLeafLanding(screenAspect: number) {
  const { spanV, spanU, cy } = frame(screenAspect)
  const leafV = 0.1 // the filmed leaf's centre in the first frame, uv y (it runs off the bottom edge)
  const y = ((leafV - (cy - spanV / 2)) / spanV) * 2 - 1
  return { x: 0, y, width: 0.32 / spanU }
}

export const JOURNEY = [
  {
    tag: '01 - Where it started',
    title: 'First fullstack build',
    body: 'An internship & career system linking\nuniversity and industry, in PHP & SQL.',
  },
  {
    tag: '02 - Learning the craft',
    title: 'ALX, frontend web dev',
    body: 'Certified in frontend development\nand professional skills with ALX.',
  },
  {
    tag: '03 - Into banking',
    title: 'IT audit & security',
    body: 'Auditing banking systems taught me\nto build with security first.',
  },
  {
    tag: '04 - Shipping',
    title: 'Secure document sharing',
    body: 'A PERN-stack platform for internal\nbank documents, deployed.',
  },
  {
    tag: '05 - Now',
    title: 'Secure, user-first fintech',
    body: 'React, Node.js & PostgreSQL,\nand always learning.',
  },
]

/** River progress (0..1) where each sheet is closest and most readable. */
const PEAKS = JOURNEY.map((_, i) => 0.2 + i * 0.16)
/** Where a sheet is most readable (world z) and how fast the water carries them. */
const Z_READ = 1.4
const FLOW = 58
const SHEET_W = 3.3
const SHEET_H = 1.95
const PAD = 0.28
/** Text floats this far above the paper, clear of its curl. */
const LIFT = 0.1

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export interface River {
  scene: Scene
  camera: PerspectiveCamera
  video: HTMLVideoElement
  resize(aspect: number): void
  /** r: river progress 0..1; mix: 0 = hidden, 1 = fully shown. */
  update(r: number, mix: number, dt: number, reduced: boolean): void
  warmup(renderer: WebGPURenderer): Promise<void>
  dispose(): void
}

export function createRiver(fonts: { serif: MSDFFont; serifMap: Texture; mono: MSDFFont; monoMap: Texture }): River {
  // the film, scrubbed — never autoplays
  const video = document.createElement('video')
  video.src = RIVER_VIDEO
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.crossOrigin = 'anonymous'
  // Safari/iOS only seeks a video that has played once
  video.addEventListener('loadedmetadata', () => {
    video.play().then(() => video.pause()).catch(() => {})
  }, { once: true })
  const map = new VideoTexture(video)
  map.colorSpace = SRGBColorSpace
  map.wrapS = MirroredRepeatWrapping
  // a paused video only presents a new frame on seek — upload each one
  const onSeeked = () => (map.needsUpdate = true)
  video.addEventListener('seeked', onSeeked)

  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 1, 0.1, 500)
  camera.position.set(0, 3.1, 7.6)
  camera.lookAt(0, 0, -5)
  scene.add(camera)
  scene.add(new HemisphereLight('#fffdf2', '#2aa59a', 2.3))
  const sun = new DirectionalLight('#fff6dc', 2.2)
  sun.position.set(-3, 9, 4) // light shafts come from the upper left in the film
  scene.add(sun)

  // ── backdrop glued to the camera: the film at "cover", cropped to the river
  const fade = uniform(0)
  const spanV = uniform(1)
  const spanU = uniform(1)
  const cy = uniform(0.5)
  const filmUv = vec2(uv().x.sub(0.5).mul(spanU).add(0.5), uv().y.sub(0.5).mul(spanV).add(cy))
  // beyond the film's sides the canyon is mirrored outward, softened and dimmed, so the
  // wide frame reads as one place with the girl in focus at its centre
  const R = 0.022
  let blur = texture(map, filmUv).rgb
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
    blur = blur.add(texture(map, filmUv.add(vec2(ox * R, oy * R))).rgb)
  }
  const inside = smoothstep(-0.06, 0.03, filmUv.x).mul(smoothstep(-0.06, 0.03, filmUv.x.oneMinus()))
  const film = mix(blur.div(13).mul(0.62), texture(map, filmUv).rgb, inside)
  const bgMat = new MeshBasicNodeMaterial({ depthWrite: false, transparent: true })
  // a soft dark edge so the sheets and header read against the bright water
  const vignette = uv().sub(0.5).length().mul(1.2).clamp(0, 1).pow(2.4).mul(0.4)
  bgMat.colorNode = mix(film, color('#06302f'), vignette)
  bgMat.opacityNode = fade
  const BG_DIST = 300
  const bg = new Mesh(new PlaneGeometry(1, 1), bgMat)
  bg.position.z = -BG_DIST
  bg.renderOrder = -1
  camera.add(bg)

  // ── the sheets: cream paper with a soft curl that ripples with the water
  const paperGeo = new PlaneGeometry(SHEET_W, SHEET_H, 24, 12)
  // the curl dips the middle down so the paper never rises into the text above it
  const curl = sin(uv().x.mul(Math.PI)).mul(-0.05).add(sin(uv().x.mul(5).add(uv().y.mul(3)).add(time.mul(1.6))).mul(0.015))
  const paperMats: MeshStandardNodeMaterial[] = []

  const sheets = JOURNEY.map((j, i) => {
    const group = new Group()
    const paperOpacity = uniform(1)
    const paperMat = new MeshStandardNodeMaterial({ transparent: true, roughness: 0.9, metalness: 0 })
    paperMat.positionNode = positionLocal.add(vec3(0, 0, curl))
    paperMat.colorNode = mix(color('#fbf5e6'), color('#efe3c8'), smoothstep(0.55, 1, uv().sub(0.5).length().mul(1.6)))
    paperMat.opacityNode = paperOpacity
    paperMats.push(paperMat)
    const paper = new Mesh(paperGeo, paperMat)
    paper.renderOrder = 1
    group.add(paper)

    const line = (font: MSDFFont, tmap: Texture, text: string, fill: string) => {
      const t = createText({
        font, map: tmap, text,
        layout: { align: 'left' },
        geometry: { anchor: 'baseline-left' },
        material: { fill, effect: wipe({ band: 0.4 }) },
      })
      t.mesh.renderOrder = 2
      group.add(t.mesh)
      return t
    }
    const tag = line(fonts.mono, fonts.monoMap, j.tag.toUpperCase(), '#2b8a8a')
    const title = line(fonts.serif, fonts.serifMap, j.title, '#10304a')
    const body = line(fonts.serif, fonts.serifMap, j.body, '#33505f')

    // set each line by size, shrinking to the sheet's inner width if needed
    const inner = SHEET_W - PAD * 2
    const fit = (t: typeof tag, size: number) => {
      const em = t.layout.metrics.fontSize
      const w = t.layout.width / em
      t.mesh.scale.setScalar(Math.min(size, inner / Math.max(w, 1e-3)))
      return t.mesh.scale.x
    }
    const left = -SHEET_W / 2 + PAD
    let y = SHEET_H / 2 - PAD - 0.12
    fit(tag, 0.13)
    tag.mesh.position.set(left, y, LIFT)
    y -= 0.5
    const ts = fit(title, 0.36)
    title.mesh.position.set(left, y, LIFT)
    y -= ts * 0.62 + 0.28
    fit(body, 0.19)
    body.mesh.position.set(left, y, LIFT)

    // lying on the water, tipped up toward the camera so it can be read
    group.rotation.x = -1.08
    const side = i % 2 === 0 ? -1 : 1
    scene.add(group)
    return { group, paperOpacity, texts: [tag, title, body], peak: PEAKS[i], side, phase: i * 1.7 }
  })

  let duration = 0
  let current = 0
  video.addEventListener('loadedmetadata', () => (duration = video.duration || 0))
  let clock = 0

  return {
    scene,
    camera,
    video,
    resize(aspect) {
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      const f = frame(aspect)
      spanV.value = f.spanV
      spanU.value = f.spanU
      cy.value = f.cy
      const fh = 2 * Math.tan((camera.fov * Math.PI) / 360) * BG_DIST
      bg.scale.set(fh * aspect, fh, 1)
      // narrow screens: sheets come down the middle, behind the girl; wide: either side of her
      const spread = Math.min(3, Math.max(0, (aspect - 0.95) * 3.4))
      for (const s of sheets) s.group.userData.x = s.side * spread
      const scale = aspect < 0.7 ? Math.max(0.48, aspect * 0.95) : aspect < 1.05 ? 0.78 : 1
      for (const s of sheets) s.group.scale.setScalar(scale)
    },
    update(r, mixIn, dt, reduced) {
      clock += dt
      fade.value = mixIn

      // scrub: ease toward the scroll position; never stack seeks
      if (duration) {
        const want = Math.min(1, Math.max(0, (r - 0.04) / 0.94)) * (duration - 0.05)
        current += (want - current) * (reduced ? 1 : Math.min(1, dt * 7))
        if (!video.seeking && Math.abs(video.currentTime - current) > 1 / 48) video.currentTime = current
      }

      for (const s of sheets) {
        const z = Z_READ - (s.peak - r) * FLOW
        const visible = mixIn > 0 && z > -26 && z < 9
        s.group.visible = visible
        if (!visible) continue
        const bob = reduced ? 0 : Math.sin(clock * 1.3 + s.phase) * 0.05
        const drift = reduced ? 0 : Math.sin(clock * 0.4 + s.phase) * 0.15
        // upstream, sheets ride near the banks and drift in as they near, so they never cross her
        const bank = s.side * Math.max(0, -z) * 0.32
        s.group.position.set((s.group.userData.x as number) + bank + drift, 0.05 + bob, z)
        s.group.rotation.z = reduced ? 0 : Math.sin(clock * 0.7 + s.phase) * 0.05 - s.side * 0.06
        // write in as it drifts close; fade with distance upstream
        const reveal = reduced ? 1 : sstep(s.peak - 0.2, s.peak - 0.06, r)
        const far = sstep(-16, -6, z)
        s.paperOpacity.value = mixIn * far
        for (const t of s.texts) {
          t.uniforms.wipeIn.value = reveal
          t.uniforms.wipeOut.value = 0
          t.uniforms.opacity.value = mixIn * far
        }
      }
    },
    async warmup(renderer) {
      for (const s of sheets) s.group.visible = true
      for (const s of sheets) for (const t of s.texts) await t.warmup(renderer, camera, scene)
      await renderer.compileAsync(scene, camera)
    },
    dispose() {
      video.removeEventListener('seeked', onSeeked)
      for (const s of sheets) for (const t of s.texts) {
        t.mesh.removeFromParent()
        t.dispose({ map: false })
      }
      paperGeo.dispose()
      for (const m of paperMats) m.dispose()
      bg.geometry.dispose()
      bgMat.dispose()
      map.dispose()
      video.pause()
      video.removeAttribute('src')
      video.load()
    },
  }
}
