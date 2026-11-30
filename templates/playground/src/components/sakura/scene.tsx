'use client'

import { useEffect, useRef, useState } from 'react'
import {
  DirectionalLight, HemisphereLight, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry,
  Ray, Scene, SRGBColorSpace, Vector2, Vector3, VideoTexture, WebGPURenderer,
} from 'three/webgpu'
import { color, float, length, mix, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec2 } from 'three/tsl'
import { composeEffects, createText, loadFont, loadFontTexture, scramble, wipe } from 'lettra/three'
import type { CreateTextOptions, TextEffect, TextHandle } from 'lettra/three'
import { createPetals } from './petals'
import { createBoldLeaf } from './leaf'
import { createRiver, riverLeafLanding } from './river'
import { createUnderwater } from './underwater'

const VIDEO = '/sakura/hero.mp4'
const VIDEO_ASPECT = 736 / 414

/** Where each piece of type lives, and the camera stop that frames it. */
const T1 = new Vector3(0, 0.2, -26) // "Secure by design" — the camera orbits it
const T2 = new Vector3(0, 0, -52) // "Built to respond"
const T3 = new Vector3(0, -6, -78) // the end of the sky: the camera tips down toward the sea

/** Journey (sakura) timeline, p in 0..1 over #journey. */
const LEAF_START = 0.8 // the bold leaf appears
/** River timeline, r in 0..1 over #river. */
const LEAF_LAND = 0.08 // ...and lands on the water here
const RIVER_IN: [number, number] = [0.02, 0.1]
/** End of the river: the water rises over the screen; the dive begins under it. */
const SUBMERGE: [number, number] = [0.9, 1]
/** Dive timeline, d in 0..1 over #dive: the curtain of water clears over this span. */
const SURFACE_CLEAR: [number, number] = [0, 0.07]

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => x * x * (3 - 2 * x)
const seg = (p: number, a: number, b: number) => ease(clamp01((p - a) / (b - a)))

/** Camera position + look target along the page, p in 0..1. */
function cameraAt(p: number, pos: Vector3, look: Vector3) {
  // 0 → .22: hero, then glide to the orbit's start
  // .22 → .5: orbit "Secure by design" from one side to the other
  // .5 → .63: on to "Built to respond"; .74 → 1: on past it, tipping down toward the sea
  const orbitR = 9
  const a0 = -0.95
  const a1 = 0.95
  const orbitPos = (a: number) => new Vector3(T1.x + Math.sin(a) * orbitR, T1.y + 0.6, T1.z + Math.cos(a) * orbitR)
  if (p < 0.22) {
    const t = seg(p, 0.06, 0.22)
    pos.copy(new Vector3(0, 0, 12)).lerp(orbitPos(a0), t)
    look.set(0, 0, 0).lerp(T1, t)
  } else if (p < 0.5) {
    const t = seg(p, 0.22, 0.5)
    pos.copy(orbitPos(a0 + (a1 - a0) * t))
    look.copy(T1)
  } else if (p < 0.74) {
    const t = seg(p, 0.5, 0.63)
    pos.copy(orbitPos(a1)).lerp(new Vector3(0, 0, T2.z + 10), t)
    look.copy(T1).lerp(T2, t)
  } else {
    const t = seg(p, 0.74, 1)
    pos.set(0, 0, T2.z + 10).lerp(new Vector3(0, 1.5, T3.z + 14), t)
    look.copy(T2).lerp(T3, t)
  }
}

export default function SakuraScene() {
  const hostRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadingLine, setLoadingLine] = useState(0)

  // lettra.dev-style loading lines
  useEffect(() => {
    if (ready) return
    const id = setInterval(() => setLoadingLine((n) => (n + 1) % 3), 900)
    return () => clearInterval(id)
  }, [ready])

  useEffect(() => {
    const host = hostRef.current!
    let disposed = false
    let cleanup = () => {}

    const video = document.createElement('video')
    video.src = VIDEO
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.autoplay = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'
    const videoReady = new Promise<void>((resolve) => {
      if (video.readyState >= 2) return resolve()
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      video.addEventListener('error', () => resolve(), { once: true })
    })

    ;(async () => {
      const renderer = new WebGPURenderer({ antialias: true })
      await renderer.init()
      if (disposed) return renderer.dispose()
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.autoClear = false // three passes per frame: sakura, river, leaf
      host.appendChild(renderer.domElement)

      const [[serif, serifMap], [mono, monoMap]] = await Promise.all([
        Promise.all([loadFont('/fonts/lora.json'), loadFontTexture('/fonts/lora.png')]),
        Promise.all([loadFont('/fonts/roboto.json'), loadFontTexture('/fonts/roboto.png')]),
        videoReady,
      ])
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!reduced) video.play().catch(() => {})

      const scene = new Scene()
      const camera = new PerspectiveCamera(42, 1, 0.1, 500)
      scene.add(camera)
      scene.add(new HemisphereLight('#dceaff', '#ffd0dd', 2.2))
      const sun = new DirectionalLight('#fff3e4', 2.4)
      sun.position.set(6, 10, 8)
      scene.add(sun)

      // ── backdrop glued to the camera: the hero film, which dissolves into its own sky,
      // and at the end of the sky the sea rises from below
      const screenAspect = uniform(1)
      const film = uniform(1) // 1 = video, 0 = sky
      const sea = uniform(0) // 0 = sky, 1 = sea
      const spanV = float(VIDEO_ASPECT).div(screenAspect).min(1)
      const spanU = screenAspect.div(VIDEO_ASPECT).min(1)
      const coverUv = vec2(uv().x.sub(0.5).mul(spanU).add(0.5), uv().y.sub(0.5).mul(spanV).add(0.5))
      const videoMap = new VideoTexture(video)
      videoMap.colorSpace = SRGBColorSpace
      const sky = mix(color('#ffe1ea'), color('#5f9cf0'), smoothstep(0.05, 0.95, uv().y))
      const seaCol = mix(color('#0f8f86'), color('#7fe3d2'), smoothstep(0.0, 0.9, uv().y))
      // the waterline climbs the screen as `sea` grows
      const waterline = smoothstep(sea.mul(1.3).sub(0.15), sea.mul(1.3).sub(0.05), uv().y).oneMinus()
      const vignette = length(uv().sub(0.5)).mul(1.15).clamp(0, 1).pow(2.2).mul(0.35)
      const bgMat = new MeshBasicNodeMaterial({ depthWrite: false })
      bgMat.colorNode = mix(mix(mix(sky, texture(videoMap, coverUv).rgb, film), seaCol, waterline), color('#1b2550'), vignette)
      const BG_DIST = 400
      const bg = new Mesh(new PlaneGeometry(1, 1), bgMat)
      bg.position.z = -BG_DIST
      bg.renderOrder = -1
      camera.add(bg)

      // ── petals
      const petals = createPetals(reduced ? 380 : 900)
      scene.add(petals.mesh)

      // ── the river and the bold leaf that carries us there
      const river = createRiver({ serif, serifMap, mono, monoMap })
      const leafLanding = riverLeafLanding(16 / 10) // mutated on resize; the leaf reads it
      const leaf = createBoldLeaf(leafLanding)
      const under = createUnderwater({ serif, serifMap, mono, monoMap })

      // ── the curtain: water rising over the screen between the river and the dive
      const curtainScene = new Scene()
      const curtainCam = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1)
      const rise = uniform(0) // 0..1 how far the water has climbed
      const clear = uniform(0) // 0..1 how far it has cleared, under the surface
      const curtainMat = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false })
      const edge = rise.mul(1.25).sub(0.12).add(sin(uv().x.mul(18).add(time.mul(3))).mul(0.018)).add(sin(uv().x.mul(7).sub(time.mul(2))).mul(0.025))
      const below = smoothstep(edge.sub(0.012), edge.add(0.012), uv().y).oneMinus() // 1 under the waterline
      const foam = smoothstep(0, 0.05, edge.sub(uv().y).abs()).oneMinus().mul(0.7) // a bright lip at the line
      curtainMat.colorNode = mix(mix(color('#0e6f80'), color('#7fe7e0'), uv().y), color('#f4ffff'), foam)
      curtainMat.opacityNode = below.max(foam).mul(clear.oneMinus())
      const curtain = new Mesh(new PlaneGeometry(1, 1), curtainMat)
      curtain.position.z = -0.5 // inside the ortho camera's 0..1 depth range
      curtainScene.add(curtain)

      // ── type
      const texts: Pick<TextHandle, 'mesh' | 'warmup' | 'dispose'>[] = []
      const make = <E extends TextEffect>(opts: CreateTextOptions<E>, at: Vector3) => {
        const t = createText<E>(opts)
        t.mesh.position.copy(at)
        scene.add(t.mesh)
        texts.push(t)
        return t
      }
      const reveal = () => wipe({ band: 0.35 })

      // the hero sits on the right, clear of the tree
      const title = make(
        { font: serif, map: serifMap, text: 'Hi, I’m\nSamrawit.', layout: { align: 'right' },
          geometry: { anchor: 'ink-center' }, material: { fill: '#ffffff', effect: reveal() } },
        new Vector3(0, 0.55, 0),
      )
      const sub = make(
        { font: serif, map: serifMap, text: 'Frontend developer & fullstack engineer —\nsecure web apps for the financial sector.',
          layout: { align: 'right' }, geometry: { anchor: 'ink-center' }, material: { fill: '#fff4f8', effect: reveal() } },
        new Vector3(0, -1.75, 0),
      )
      const angle = make(
        { font: serif, map: serifMap, text: 'Secure by\ndesign.', layout: { align: 'center' },
          geometry: { anchor: 'ink-center' }, material: { fill: '#ffffff', effect: reveal() } },
        T1,
      )

      // "Built to respond": glyphs near the pointer re-roll and blush
      const near = uniform(new Vector2(999, 999))
      const nearOn = uniform(0)
      const field = positionWorld.xy.sub(near).length().div(1.8).oneMinus().clamp(0, 1).mul(nearOn)
      const blush: TextEffect = { uniforms: {}, stages: { color: (prev) => mix(prev, color('#ff8fb4'), field) } }
      const respond = make(
        { font: serif, map: serifMap, text: 'Built to\nrespond.', layout: { align: 'center' }, geometry: { anchor: 'ink-center' },
          material: {
            fill: '#ffffff',
            effect: composeEffects(reveal(), scramble({ font: serif, chars: 'abcdefghijklmnopqrstuvwxyz', drive: field }), blush),
          } },
        T2,
      )

      /** Scale a line so its ink spans `frac` of the view width at `dist`. */
      const fitWidth = (t: Pick<TextHandle, 'mesh' | 'layout'>, dist: number, frac: number, maxH: number) => {
        const tanH = Math.tan((camera.fov * Math.PI) / 360)
        const viewH = 2 * tanH * dist
        const viewW = viewH * camera.aspect
        const em = t.layout.metrics.fontSize
        const w = t.layout.width / em
        const h = t.layout.height / em
        t.mesh.scale.setScalar(Math.min((viewW * frac) / Math.max(w, 1e-3), (viewH * maxH) / Math.max(h, 1e-3)))
      }
      const inkW = (t: Pick<TextHandle, 'mesh' | 'layout'>) => (t.layout.width / t.layout.metrics.fontSize) * t.mesh.scale.x
      const inkH = (t: Pick<TextHandle, 'mesh' | 'layout'>) => (t.layout.height / t.layout.metrics.fontSize) * t.mesh.scale.y
      const fitAll = () => {
        const wide = camera.aspect > 1.05
        const tablet = camera.aspect >= 0.7 && camera.aspect <= 1.05
        fitWidth(title, 12, wide ? (camera.aspect < 1.35 ? 0.36 : 0.3) : tablet ? 0.68 : 0.8, 0.22)
        fitWidth(sub, 12, wide ? (camera.aspect < 1.35 ? 0.36 : 0.3) : tablet ? 0.74 : 0.86, wide ? 0.055 : 0.085)
        fitWidth(angle, 9, wide ? 0.46 : 0.78, 0.32)
        fitWidth(respond, 10, wide ? 0.44 : 0.78, 0.32)
        // right-align the hero pair against a margin; centre it on narrow/tablet portrait screens
        const viewW = 2 * Math.tan((camera.fov * Math.PI) / 360) * 12 * camera.aspect
        const right = viewW / 2 - viewW * 0.07
        title.mesh.position.x = wide ? right - inkW(title) / 2 : 0
        sub.mesh.position.x = wide ? right - inkW(sub) / 2 : 0
        title.mesh.position.y = wide ? 0.7 : 0.85
        sub.mesh.position.y = title.mesh.position.y - inkH(title) / 2 - (wide ? 0.45 : 0.3) - inkH(sub) / 2
      }

      try {
        for (const t of texts) await t.warmup(renderer, camera, scene)
        await river.warmup(renderer)
        await under.warmup(renderer)
        await renderer.compileAsync(curtainScene, curtainCam)
        await renderer.compileAsync(leaf.scene, leaf.camera)
      } catch (e) {
        texts.forEach((t) => t.dispose({ map: false }))
        river.dispose()
        leaf.dispose()
        under.dispose()
        throw e
      }
      if (disposed) {
        texts.forEach((t) => t.dispose({ map: false }))
        petals.dispose()
        river.dispose()
        leaf.dispose()
        under.dispose()
        return renderer.dispose()
      }
      for (const t of [title, sub, angle, respond]) {
        t.uniforms.wipeIn.value = reduced ? 1 : 0
        t.uniforms.wipeOut.value = 0
      }

      // ── scroll: measured once per resize, eased every frame
      const zones = { journeyEnd: 1, riverStart: 0, riverLen: 1, riverEnd: 1, diveLen: 1, diveEnd: 1 }
      const measure = () => {
        const j = document.getElementById('journey')
        const rv = document.getElementById('river')
        const jBottom = j ? j.offsetTop + j.offsetHeight : document.documentElement.scrollHeight
        zones.journeyEnd = Math.max(1, jBottom - innerHeight)
        zones.riverStart = zones.journeyEnd
        zones.riverLen = Math.max(1, rv ? rv.offsetHeight : 1)
        zones.riverEnd = zones.riverStart + zones.riverLen
        const dv = document.getElementById('dive')
        zones.diveLen = Math.max(1, dv ? dv.offsetHeight : 1)
        zones.diveEnd = zones.riverEnd + zones.diveLen
      }
      let smoothY = scrollY
      let diving = false

      // ── input
      const ndc = new Vector2()
      let pointerIn = false
      const ray = new Ray()
      const lastHit = new Vector3()
      const hit = new Vector3()
      const pointerVel = new Vector3()
      const onScroll = () => {
        if (hintRef.current) hintRef.current.style.opacity = scrollY > innerHeight * 0.05 ? '0' : '1'
      }
      const onMove = (e: PointerEvent) => {
        ndc.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1))
        pointerIn = true
      }
      const onLeave = () => {
        pointerIn = false
        nearOn.value = 0
      }
      const onDown = (e: PointerEvent) => {
        if ((e.target as HTMLElement).closest('a, button')) return
        onMove(e)
        ray.origin.copy(camera.position)
        if (diving) under.burst(ndc)
        else {
          ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize()
          petals.gust(ray)
        }
      }
      const onResize = () => {
        const w = host.clientWidth
        const h = host.clientHeight
        renderer.setSize(w, h)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        screenAspect.value = camera.aspect
        const fh = 2 * Math.tan((camera.fov * Math.PI) / 360) * BG_DIST
        bg.scale.set(fh * camera.aspect, fh, 1)
        fitAll()
        river.resize(camera.aspect)
        // re-aim the leaf at where the filmed leaf sits at this screen shape
        const landing = riverLeafLanding(camera.aspect)
        leafLanding.x = landing.x
        leafLanding.y = landing.y
        leafLanding.width = landing.width
        leaf.resize(camera.aspect)
        under.resize(camera.aspect)
        measure()
      }
      onResize()
      onScroll()
      addEventListener('scroll', onScroll, { passive: true })
      addEventListener('pointermove', onMove)
      addEventListener('pointerdown', onDown)
      document.addEventListener('pointerleave', onLeave)
      addEventListener('resize', onResize)
      setReady(true)

      const pos = new Vector3()
      const look = new Vector3()
      const fwd = new Vector3()
      const centre = new Vector3()
      const sway = new Vector2()
      const startAt = performance.now()
      let last = startAt

      renderer.setAnimationLoop((now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        const time = (now - startAt) / 1000

        smoothY += (scrollY - smoothY) * (reduced ? 1 : Math.min(1, dt * 4))
        const p = clamp01(smoothY / zones.journeyEnd)
        const r = clamp01((smoothY - zones.riverStart) / zones.riverLen)
        const d = clamp01((smoothY - zones.riverEnd) / zones.diveLen)
        const past = clamp01((smoothY - zones.diveEnd) / (innerHeight * 0.45))
        diving = smoothY > zones.riverEnd
        document.documentElement.toggleAttribute('data-past-journey', past > 0.5)
        const riverMix = seg(r, RIVER_IN[0], RIVER_IN[1])

        // ── the sakura sky (skipped once the river has fully taken over)
        if (riverMix < 1) {
          cameraAt(p, pos, look)
          if (!reduced && pointerIn) sway.lerp(ndc, Math.min(1, dt * 2.5))
          else sway.lerp(new Vector2(), Math.min(1, dt * 2))
          camera.position.copy(pos).add(new Vector3(sway.x * 0.45, sway.y * 0.25, 0))
          camera.lookAt(look)

          film.value = 1 - seg(p, 0.05, 0.2)
          sea.value = seg(p, 0.84, 1)
          if (film.value <= 0 && !video.paused) video.pause()
          else if (film.value > 0 && video.paused && !reduced) video.play().catch(() => {})

          if (pointerIn) {
            ray.origin.copy(camera.position)
            ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize()
            ray.at(camera.position.distanceTo(look), hit)
            pointerVel.subVectors(hit, lastHit).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 30)
            lastHit.copy(hit)
            petals.setPointer(reduced ? null : ray, pointerVel)
            const tz = (T2.z - ray.origin.z) / ray.direction.z
            if (tz > 0) {
              near.value.set(ray.origin.x + ray.direction.x * tz, ray.origin.y + ray.direction.y * tz)
              nearOn.value = 1
            } else nearOn.value = 0
          } else {
            petals.setPointer(null, pointerVel.set(0, 0, 0))
          }

          camera.getWorldDirection(fwd)
          centre.copy(camera.position).addScaledVector(fwd, 14)
          petals.update(reduced ? dt * 0.25 : dt, time, centre)

          if (!reduced) {
            title.uniforms.wipeIn.value = seg(now - startAt, 200, 1900)
            sub.uniforms.wipeIn.value = seg(now - startAt, 900, 2600)
            title.uniforms.wipeOut.value = sub.uniforms.wipeOut.value = seg(p, 0.08, 0.16)
            angle.uniforms.wipeIn.value = seg(p, 0.14, 0.24)
            angle.uniforms.wipeOut.value = seg(p, 0.5, 0.58)
            respond.uniforms.wipeIn.value = seg(p, 0.55, 0.63)
            respond.uniforms.wipeOut.value = seg(p, 0.74, 0.8)
          }
          angle.mesh.rotation.y = Math.atan2(camera.position.x - T1.x, camera.position.z - T1.z) * 0.35
        }

        // ── the bold leaf: across the end of the sky, onto the river
        const flight = p < 1 ? clamp01((p - LEAF_START) / (1 - LEAF_START)) * 0.8 : 0.8 + clamp01(r / LEAF_LAND) * 0.2
        leaf.update(reduced ? (flight > 0 ? 1 : 0) : flight, time)

        // ── the river, then under it
        if (!diving) river.update(r, riverMix, dt, reduced)
        else under.update(d, dt, time, pointerIn ? ndc : null, reduced)
        rise.value = diving ? 1 : seg(r, SUBMERGE[0], SUBMERGE[1])
        clear.value = diving ? seg(d, SURFACE_CLEAR[0], SURFACE_CLEAR[1]) : 0

        renderer.clear()
        if (diving) {
          renderer.render(under.scene, under.camera)
        } else {
          if (riverMix < 1) renderer.render(scene, camera)
          if (riverMix > 0) {
            renderer.clearDepth()
            renderer.render(river.scene, river.camera)
          }
          if (leaf.visible) {
            renderer.clearDepth()
            leaf.render(renderer)
          }
        }
        if (rise.value > 0 && clear.value < 1) {
          renderer.clearDepth()
          renderer.render(curtainScene, curtainCam)
        }
      })

      cleanup = () => {
        renderer.setAnimationLoop(null)
        removeEventListener('scroll', onScroll)
        document.documentElement.removeAttribute('data-past-journey')
        removeEventListener('pointermove', onMove)
        removeEventListener('pointerdown', onDown)
        document.removeEventListener('pointerleave', onLeave)
        removeEventListener('resize', onResize)
        for (const t of texts) {
          t.mesh.removeFromParent()
          t.dispose({ map: false })
        }
        river.dispose()
        leaf.dispose()
        under.dispose()
        curtain.geometry.dispose()
        curtainMat.dispose()
        serifMap.dispose()
        monoMap.dispose()
        petals.dispose()
        bg.geometry.dispose()
        bgMat.dispose()
        videoMap.dispose()
        renderer.dispose()
        renderer.domElement.remove()
      }
    })().catch((error) => {
      console.error('[sakura] scene failed to start', error)
      if (!disposed) setFailed(true)
    })

    return () => {
      disposed = true
      cleanup()
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [])

  return (
    <>
      <div ref={hostRef} className="fixed inset-0 z-0 touch-pan-y" aria-hidden="true" />

      <div
        ref={hintRef}
        className="pointer-events-none fixed inset-x-0 bottom-5 z-10 flex flex-col items-center gap-1.5 px-4 text-center font-mono text-[10px] tracking-[0.12em] text-white uppercase transition-opacity duration-700 [text-shadow:0_1px_8px_rgb(0_0_0/0.35)] sm:bottom-7 sm:gap-2 sm:text-[11px]"
      >
        <span>Scroll down</span>
        <span className="normal-case tracking-normal opacity-80">move or drag to stir · tap for a gust</span>
      </div>

      {!ready && !failed && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#5f9cf0] px-6 text-center font-mono text-xs tracking-[0.12em] text-white uppercase">
          {['Planting seeds…', 'Growing the tree…', 'Setting the scene…'][loadingLine]}
        </div>
      )}
      {failed && (
        <div className="fixed inset-0 z-10 flex items-center justify-center px-6 text-center">
          <video src={VIDEO} poster="/sakura/poster.jpg" autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover" />
          <p className="relative font-serif text-3xl text-white [text-shadow:0_2px_20px_rgb(0_0_0/0.3)] sm:text-5xl">Hi, I’m Samrawit.</p>
        </div>
      )}
    </>
  )
}
