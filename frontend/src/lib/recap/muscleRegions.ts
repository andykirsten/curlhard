// Muskelregionen auf dem Körpermodell (public/models/body.json, 1,8 m hoch, Füße auf y=0, Blick nach +z, A-Pose).
// Bewusst ohne three: läuft auch in jsdom. Die Koordinaten stammen vom echten Mesh und wurden per Screenshot nachjustiert.

export const MUSCLE_NAMES = [
  'Brust',
  'Rücken',
  'Schultern',
  'Bizeps',
  'Trizeps',
  'Unterarme',
  'Bauch',
  'Quadrizeps',
  'Beinbeuger',
  'Gesäß',
  'Waden',
  'Unterer Rücken',
  'Trapez',
] as const

type V3 = [number, number, number]

/** Ellipsoid der rechten Körperhälfte (x ≥ 0, über abs(x) gespiegelt); `tilt` neigt die Längsachse nach außen-unten (rad). */
export interface Ellipsoid {
  c: V3
  r: V3
  tilt?: number
}

export interface Region {
  side: 'front' | 'back'
  /** Fläche gehört unabhängig von der Blickrichtung dazu (Schulter, Unterarm rundum). */
  bothSides?: boolean
  ellipsoids: Ellipsoid[]
}

export interface CameraPose {
  position: V3
  target: V3
}

/** Totale: ganze Figur, passt im Handy-Hochformat in die oberen zwei Drittel. */
export const TOTAL_POSE: CameraPose = {
  target: [0, 0.9, 0],
  position: [0, 0.9 + 5.4 * Math.sin(0.1), 5.4 * Math.cos(0.1)],
}

export const MUSCLE_REGIONS: Record<string, Region> = {
  Brust: { side: 'front', ellipsoids: [{ c: [0.09, 1.32, 0.11], r: [0.13, 0.1, 0.09] }] },
  Rücken: { side: 'back', ellipsoids: [{ c: [0.09, 1.25, -0.12], r: [0.14, 0.15, 0.09] }] },
  Schultern: {
    side: 'front',
    bothSides: true,
    ellipsoids: [{ c: [0.25, 1.43, -0.02], r: [0.08, 0.08, 0.11] }],
  },
  Bizeps: {
    side: 'front',
    ellipsoids: [{ c: [0.35, 1.29, 0.03], r: [0.065, 0.11, 0.08], tilt: 0.8 }],
  },
  Trizeps: {
    side: 'back',
    ellipsoids: [{ c: [0.34, 1.3, -0.07], r: [0.065, 0.12, 0.08], tilt: 0.8 }],
  },
  // Unterarm zeigt in der A-Pose schräg nach vorn: Kette aus Kugeln vom Ellbogen zum Handgelenk
  Unterarme: {
    side: 'front',
    bothSides: true,
    ellipsoids: [
      { c: [0.445, 1.185, 0.04], r: [0.065, 0.065, 0.065] },
      { c: [0.48, 1.15, 0.1], r: [0.065, 0.065, 0.065] },
      { c: [0.515, 1.115, 0.16], r: [0.055, 0.055, 0.055] },
    ],
  },
  Bauch: { side: 'front', ellipsoids: [{ c: [0.03, 1.12, 0.1], r: [0.11, 0.13, 0.08] }] },
  Quadrizeps: { side: 'front', ellipsoids: [{ c: [0.12, 0.69, 0.08], r: [0.09, 0.21, 0.09] }] },
  Beinbeuger: { side: 'back', ellipsoids: [{ c: [0.12, 0.66, -0.09], r: [0.09, 0.19, 0.08] }] },
  Gesäß: { side: 'back', ellipsoids: [{ c: [0.09, 0.92, -0.12], r: [0.11, 0.1, 0.08] }] },
  Waden: { side: 'back', ellipsoids: [{ c: [0.15, 0.39, -0.11], r: [0.08, 0.15, 0.08] }] },
  'Unterer Rücken': { side: 'back', ellipsoids: [{ c: [0.03, 1.08, -0.1], r: [0.1, 0.09, 0.07] }] },
  Trapez: {
    side: 'back',
    ellipsoids: [
      { c: [0.03, 1.43, -0.12], r: [0.15, 0.09, 0.08] },
      { c: [0.02, 1.52, -0.08], r: [0.08, 0.08, 0.07] },
    ],
  },
}

/** Glatte Vertex-Normalen (flächengewichtet) aus dem Dreiecks-Index; gleiche Logik für Szene und Test. */
export function vertexNormals(
  positions: ArrayLike<number>,
  triangles: ArrayLike<number>,
): Float32Array {
  const normals = new Float32Array(positions.length)
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t]! * 3
    const b = triangles[t + 1]! * 3
    const c = triangles[t + 2]! * 3
    const ux = positions[b]! - positions[a]!
    const uy = positions[b + 1]! - positions[a + 1]!
    const uz = positions[b + 2]! - positions[a + 2]!
    const vx = positions[c]! - positions[a]!
    const vy = positions[c + 1]! - positions[a + 1]!
    const vz = positions[c + 2]! - positions[a + 2]!
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    for (const i of [a, b, c]) {
      normals[i] = normals[i]! + nx
      normals[i + 1] = normals[i + 1]! + ny
      normals[i + 2] = normals[i + 2]! + nz
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1
    for (let k = i; k < i + 3; k++) normals[k] = normals[k]! / len
  }
  return normals
}

export interface Assignment {
  /** Index in MUSCLE_NAMES, −1 = keiner */
  index: Float32Array
  /** 1 im Kern der Region, fällt zum Rand weich auf 0 */
  weight: Float32Array
}

const FRONT_NZ = -0.15
const BACK_NZ = 0.15

/** Normierter quadrierter Abstand zum Ellipsoid (< 1 = innen). */
function ellipsoidDistance(e: Ellipsoid, x: number, y: number, z: number): number {
  const dx = Math.abs(x) - e.c[0]
  const dy = y - e.c[1]
  const t = e.tilt ?? 0
  const lx = dx * Math.cos(t) + dy * Math.sin(t)
  const ly = -dx * Math.sin(t) + dy * Math.cos(t)
  const lz = z - e.c[2]
  return (lx / e.r[0]) ** 2 + (ly / e.r[1]) ** 2 + (lz / e.r[2]) ** 2
}

/** Pro Vertex der nächstgelegene Muskel (kleinster normierter Abstand < 1), getrennt nach Vorder-/Rückseite über die Normale. */
export function assignMusclesSoft(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
): Assignment {
  const n = positions.length / 3
  const index = new Float32Array(n).fill(-1)
  const weight = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3]!
    const y = positions[i * 3 + 1]!
    const z = positions[i * 3 + 2]!
    const nz = normals[i * 3 + 2]!
    let best = 1
    MUSCLE_NAMES.forEach((name, m) => {
      const region = MUSCLE_REGIONS[name]!
      if (!region.bothSides && (region.side === 'front' ? nz < FRONT_NZ : nz > BACK_NZ)) return
      for (const e of region.ellipsoids) {
        const d = ellipsoidDistance(e, x, y, z)
        if (d < best) {
          best = d
          index[i] = m
        }
      }
    })
    if (index[i]! >= 0) weight[i] = 1 - smoothstep(0.45, 1, best)
  }
  return { index, weight }
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Muskel-Index pro Vertex (−1 = keiner). */
export function assignMuscles(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
): Float32Array {
  return assignMusclesSoft(positions, normals).index
}

const FRONT_AZIMUTH = (22 * Math.PI) / 180
const BACK_AZIMUTH = Math.PI - FRONT_AZIMUTH
const ELEVATION = (12 * Math.PI) / 180

const MIDLINE = 0.08
const MIN_DIST = 1.4
const WIDTH_FACTOR = 4.9
const HEIGHT_FACTOR = 3.9

/** [xMin, xMax, yMin, yMax] der Region auf der rechten Körperhälfte, Neigung berücksichtigt. */
function regionBounds(region: Region): [number, number, number, number] {
  const boxes = region.ellipsoids.map(({ c, r, tilt = 0 }) => {
    const hx = Math.hypot(r[0] * Math.cos(tilt), r[1] * Math.sin(tilt))
    const hy = Math.hypot(r[0] * Math.sin(tilt), r[1] * Math.cos(tilt))
    return [c[0] - hx, c[0] + hx, c[1] - hy, c[1] + hy] as const
  })
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.max(...boxes.map((b) => b[1])),
    Math.min(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ]
}

/** Mittelpunkt der Region (rechte Körperhälfte). */
export function regionCenter(region: Region): V3 {
  const k = region.ellipsoids.length
  return [0, 1, 2].map((a) => region.ellipsoids.reduce((s, e) => s + e.c[a]!, 0) / k) as V3
}

/**
 * Kamerapose für einen Muskel: leicht schräg von oben/seitlich, Abstand nach Regionsgröße.
 * Ausgelegt auf Handy-Hochformat (390×844, vertikaler Öffnungswinkel 32°). Unbekannter Name → undefined (Totale).
 */
export function cameraPose(name: string): CameraPose | undefined {
  // includes statt Index-Zugriff: eigene Gruppennamen wie "constructor" dürfen nichts treffen
  if (!(MUSCLE_NAMES as readonly string[]).includes(name)) return undefined
  const region = MUSCLE_REGIONS[name]!
  const [x0, x1, y0, y1] = regionBounds(region)
  const [, , cz] = regionCenter(region)
  // Reicht die Region an die Mittellinie, leuchten beide Seiten zusammen: Blick mittig, sonst auf die rechte Seite.
  const mirrored = x0 < MIDLINE
  const width = mirrored ? 2 * x1 : x1 - x0
  const target: V3 = [mirrored ? 0 : (x0 + x1) / 2, (y0 + y1) / 2, cz]
  const dist = Math.max(MIN_DIST, width * WIDTH_FACTOR, (y1 - y0) * HEIGHT_FACTOR)
  const az = region.side === 'front' ? FRONT_AZIMUTH : BACK_AZIMUTH
  return {
    target,
    position: [
      target[0] + dist * Math.sin(az) * Math.cos(ELEVATION),
      target[1] + dist * Math.sin(ELEVATION),
      target[2] + dist * Math.cos(az) * Math.cos(ELEVATION),
    ],
  }
}
