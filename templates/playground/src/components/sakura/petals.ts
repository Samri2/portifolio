import {
  BufferAttribute, Color, DoubleSide, InstancedMesh, MeshStandardNodeMaterial, Object3D, Ray, Shape,
  ShapeGeometry, Vector3,
} from 'three/webgpu'
import { mix, positionGeometry, vec3 } from 'three/tsl'

/**
 * Generated sakura petals: one InstancedMesh, simulated on the CPU.
 * They fall, flutter and drift on a soft wind, wrap around a box that follows the
 * camera, and react to the pointer — moving it stirs the petals it passes,
 * clicking blows a gust outward from the cursor.
 */

const PALETTE = ['#ffc3d6', '#ffb0c8', '#ffd6e3', '#ff9dbb', '#fff0f4', '#f7a6c2']

/** A notched cherry petal, cupped so it catches light from every side. */
function petalGeometry() {
  const s = new Shape()
  s.moveTo(0, 0)
  s.bezierCurveTo(0.34, 0.12, 0.42, 0.68, 0.14, 1)
  s.lineTo(0, 0.88) // the notch at the tip
  s.lineTo(-0.14, 1)
  s.bezierCurveTo(-0.42, 0.68, -0.34, 0.12, 0, 0)
  const geo = new ShapeGeometry(s, 10)
  const pos = geo.attributes.position as BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    // cup across the width, curl slightly along the length
    pos.setZ(i, x * x * 1.1 - (y - 0.5) * (y - 0.5) * 0.25)
  }
  geo.translate(0, -0.5, 0)
  geo.computeVertexNormals()
  return geo
}

export interface PetalField {
  mesh: InstancedMesh
  /** Advance the simulation; `centre` is where the petal volume is kept (ahead of the camera). */
  update(dt: number, time: number, centre: Vector3): void
  /** Pointer as a world-space ray, plus how fast it moved (world units / s) — or null when away. */
  setPointer(ray: Ray | null, velocity: Vector3): void
  /** A gust blowing outward from the pointer ray. */
  gust(ray: Ray): void
  dispose(): void
}

export function createPetals(count: number, half = new Vector3(16, 11, 20)): PetalField {
  const geo = petalGeometry()
  const mat = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.55, metalness: 0 })
  // pale at the base, fuller toward the tip; instance colours tint it
  mat.colorNode = mix(vec3(1, 1, 1), vec3(0.94, 0.86, 0.9), positionGeometry.y.add(0.5).clamp(0, 1))
  // a little self-light so backlit petals glow instead of going grey
  mat.emissiveNode = vec3(0.16, 0.08, 0.11)

  const mesh = new InstancedMesh(geo, mat, count)
  mesh.frustumCulled = false

  const P = new Float32Array(count * 3) // position
  const V = new Float32Array(count * 3) // velocity
  const R = new Float32Array(count * 3) // euler rotation
  const W = new Float32Array(count * 3) // spin
  const S = new Float32Array(count) // scale
  const F = new Float32Array(count) // flutter phase

  const rand = (a: number, b: number) => a + Math.random() * (b - a)
  const col = new Color()
  for (let i = 0; i < count; i++) {
    P[i * 3] = rand(-half.x, half.x)
    P[i * 3 + 1] = rand(-half.y, half.y)
    P[i * 3 + 2] = rand(-half.z, half.z)
    R[i * 3] = rand(0, Math.PI * 2)
    R[i * 3 + 1] = rand(0, Math.PI * 2)
    R[i * 3 + 2] = rand(0, Math.PI * 2)
    W[i * 3] = rand(-1, 1)
    W[i * 3 + 1] = rand(-1, 1)
    W[i * 3 + 2] = rand(-1, 1)
    S[i] = rand(0.16, 0.34)
    F[i] = rand(0, Math.PI * 2)
    mesh.setColorAt(i, col.set(PALETTE[i % PALETTE.length]))
  }
  mesh.instanceColor!.needsUpdate = true

  let pointer: Ray | null = null
  const pointerVel = new Vector3()
  const dummy = new Object3D()
  const p = new Vector3()
  const c = new Vector3()
  const away = new Vector3()
  const swirl = new Vector3()

  // falloff around the pointer ray, in world units
  const STIR_RADIUS = 2.2

  const wrap = (v: number, centre: number, h: number) => {
    if (v < centre - h) return v + h * 2
    if (v > centre + h) return v - h * 2
    return v
  }

  return {
    mesh,
    setPointer(ray, velocity) {
      pointer = ray
      pointerVel.copy(velocity)
    },
    gust(ray) {
      for (let i = 0; i < count; i++) {
        p.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])
        ray.closestPointToPoint(p, c)
        away.subVectors(p, c)
        const d = away.length()
        const R0 = 5
        if (d > R0 || d < 1e-4) continue
        const k = (1 - d / R0) ** 1.5 * 14
        away.multiplyScalar(k / d)
        V[i * 3] += away.x
        V[i * 3 + 1] += away.y + k * 0.25
        V[i * 3 + 2] += away.z
        W[i * 3] += rand(-6, 6)
        W[i * 3 + 2] += rand(-6, 6)
      }
    },
    update(dt, time, centre) {
      const gx = Math.sin(time * 0.23) * 0.5 + 0.35 // a breeze that leans and eases
      const gz = Math.cos(time * 0.17) * 0.25
      for (let i = 0; i < count; i++) {
        const ix = i * 3
        const iy = ix + 1
        const iz = ix + 2
        const ph = F[i]

        // wind + gravity, with each petal's own flutter
        const flutter = Math.sin(time * 2.1 + ph) * 0.6
        const tx = gx + Math.sin(time * 0.7 + P[iz] * 0.15 + ph) * 0.35 + flutter * 0.5
        const ty = -0.55 + Math.cos(time * 1.7 + ph) * 0.25
        const tz = gz + Math.cos(time * 0.6 + P[ix] * 0.12 + ph) * 0.3
        const drag = Math.min(1, dt * 1.6)
        V[ix] += (tx - V[ix]) * drag
        V[iy] += (ty - V[iy]) * drag
        V[iz] += (tz - V[iz]) * drag

        // the pointer stirs: pushes petals off its ray, swirls them, and drags them along
        if (pointer) {
          p.set(P[ix], P[iy], P[iz])
          pointer.closestPointToPoint(p, c)
          away.subVectors(p, c)
          const d = away.length()
          if (d < STIR_RADIUS && d > 1e-4) {
            const k = (1 - d / STIR_RADIUS) ** 2
            away.multiplyScalar(1 / d)
            swirl.crossVectors(pointer.direction, away)
            const push = k * dt * 22
            V[ix] += (away.x * 0.7 + swirl.x * 0.6) * push + pointerVel.x * k * dt * 2.2
            V[iy] += (away.y * 0.7 + swirl.y * 0.6) * push + pointerVel.y * k * dt * 2.2
            V[iz] += (away.z * 0.7 + swirl.z * 0.6) * push + pointerVel.z * k * dt * 2.2
            W[ix] += k * dt * 18 * Math.sign(W[ix] || 1)
          }
        }

        P[ix] = wrap(P[ix] + V[ix] * dt, centre.x, half.x)
        P[iy] = wrap(P[iy] + V[iy] * dt, centre.y, half.y)
        P[iz] = wrap(P[iz] + V[iz] * dt, centre.z, half.z)

        // tumble, settling back toward a lazy spin
        for (let a = 0; a < 3; a++) {
          W[ix + a] += (Math.sign(W[ix + a] || 1) * 0.8 - W[ix + a]) * Math.min(1, dt * 0.8)
          R[ix + a] += W[ix + a] * dt
        }

        dummy.position.set(P[ix], P[iy], P[iz])
        dummy.rotation.set(R[ix], R[iy], R[iz])
        dummy.scale.setScalar(S[i])
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      geo.dispose()
      mat.dispose()
      mesh.dispose()
    },
  }
}
