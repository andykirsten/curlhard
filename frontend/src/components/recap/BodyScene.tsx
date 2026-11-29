// 3D-Bühne für das Trainings-Resümee: leuchtendes Drahtgitter-Körpermodell, das per Props gesteuert wird.
// Einziger Ort mit `three`-Import, damit three in einem eigenen Lazy-Chunk landet. Die Regie (Schritte, HUD) liegt außerhalb.
// Die Komponente füllt den nächsten positionierten Vorfahren (absolute inset-0).
import { useEffect, useRef, useState } from 'react'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  LineSegments,
  Mesh,
  NoBlending,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from 'three'
import {
  assignMusclesSoft,
  cameraPose,
  MUSCLE_NAMES,
  MUSCLE_REGIONS,
  regionCenter,
  TOTAL_POSE,
  vertexNormals,
  type CameraPose,
} from '@/lib/recap/muscleRegions'

export interface BodySceneProps {
  /** Intensität 0..1 pro Muskelname (nur im Finale als Heatmap genutzt) */
  intensities: Record<string, number>
  /** Aktiver Muskel der Tour; null oder unbekannter Name → Totale */
  active: string | null
  flash: 'none' | 'pr'
  phase: 'intro' | 'tour' | 'finale'
  reducedMotion: boolean
}

const BG = '#0D0C0B'
const FOV = 32
const NOMINAL_ASPECT = 390 / 844 // Posen sind für Handy-Hochformat berechnet
const VIEW_SHIFT = 0.17 // Bild nach oben schieben: das untere Drittel verdeckt später die KPI-Karte
const FLIGHT_SEC = 1.1
const SCAN_SEC = 2.6
const SPARKS = 40

// ---------- Shader ----------

const COMMON = /* glsl */ `
  uniform float uHeat[13];
  uniform float uActive;
  uniform vec3 uCenter;
  uniform float uScanY;
  uniform float uTime;
  uniform float uMotion;
  uniform float uIgnite;
  varying float vHeat;
  varying float vAct;
  varying float vWave;
  varying float vRim;
  varying float vY;
  varying float vDensity;
`

const VERT = /* glsl */ `
  ${COMMON}
  attribute float aMuscle;
  attribute float aWeight;
  attribute float aDensity;
  void main() {
    vDensity = aDensity;
    int m = int(max(aMuscle + 0.5, 0.0));
    float w = aMuscle < -0.5 ? 0.0 : aWeight;
    vHeat = w * uHeat[m];
    vAct = (abs(aMuscle - uActive) < 0.5 ? 1.0 : 0.0) * w;
    float d = distance(vec3(abs(position.x), position.y, position.z), uCenter);
    float ph = fract(uTime * 0.9 - d * 2.2);
    vWave = vAct * uMotion * smoothstep(0.0, 0.06, ph) * (1.0 - smoothstep(0.06, 0.5, ph)) * (1.0 - smoothstep(0.1, 0.55, d));
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vRim = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    vY = position.y;
    gl_Position = projectionMatrix * mv;
  }
`

const FRAG_COMMON = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uGold;
  uniform float uFlash;
  uniform float uDim;
  float scanEdge() { return exp(-abs(vY - uScanY) * 35.0) * (1.0 - smoothstep(1.8, 1.95, uScanY)); }
  float scanBelow() { return 1.0 - smoothstep(uScanY - 0.01, uScanY + 0.01, vY); }
`

const LINE_FRAG = /* glsl */ `
  ${COMMON}
  ${FRAG_COMMON}
  void main() {
    float lvl = uDim + vRim * 0.45;
    lvl += pow(vHeat, 1.5) * (1.15 + uIgnite * vAct * 1.6);
    lvl += vWave * 1.4;
    vec3 col = uColor * lvl + vec3(1.0, 0.75, 0.45) * pow(vHeat, 3.0) * 0.32;
    col = mix(col, uGold * min(0.55 + 0.35 * lvl, 1.0), clamp(uFlash * vAct, 0.0, 1.0));
    float edge = scanEdge();
    col = (col * scanBelow() + vec3(1.0, 0.88, 0.7) * edge * 1.5) * vDensity;
    gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
  }
`

const GLOW_FRAG = /* glsl */ `
  ${COMMON}
  ${FRAG_COMMON}
  void main() {
    float a = pow(vHeat, 1.5) * (0.17 + 0.3 * vRim) + vWave * 0.35 + vAct * uIgnite * 0.3;
    vec3 col = mix(uColor, vec3(1.0, 0.72, 0.4), vHeat * 0.12) * a;
    col = mix(col, uGold * vec3(1.0, 0.82, 0.7) * a * 1.2, clamp(uFlash * vAct, 0.0, 1.0));
    col = col * scanBelow() + uColor * scanEdge() * 0.35;
    gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
  }
`

const FILL_FRAG = /* glsl */ `
  ${COMMON}
  ${FRAG_COMMON}
  void main() {
    if (vY > uScanY) discard;
    vec3 col = vec3(0.034, 0.03, 0.027) + uColor * (0.05 * pow(vRim, 2.5) + vHeat * 0.04);
    gl_FragColor = vec4(col, 1.0);
  }
`

const SPARK_VERT = /* glsl */ `
  attribute float aLife;
  uniform float uPx;
  varying float vLife;
  void main() {
    vLife = aLife;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = (1.0 - aLife * 0.6) * 44.0 * uPx / max(-mv.z, 0.1);
    gl_Position = projectionMatrix * mv;
  }
`

const SPARK_FRAG = /* glsl */ `
  uniform vec3 uGold;
  varying float vLife;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = (smoothstep(0.5, 0.0, r) * 0.7 + smoothstep(0.18, 0.05, r)) * (1.0 - vLife * vLife);
    vec3 col = mix(uGold, vec3(1.0, 0.95, 0.8), 0.35) * a;
    gl_FragColor = vec4(col, a);
  }
`

// ---------- Helfer ----------

type RGB = [number, number, number]

function hslToRgb(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h * 12) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [f(0), f(8), f(4)]
}

/** CSS-Variable ("12 100% 55%") als Display-RGB; die Szene ist immer dunkel, daher Mindesthelligkeit wie im Dark-Theme. */
function cssColor(name: string, minLightness: number, fallback: RGB): RGB {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const m = /^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(raw)
  if (!m) return fallback
  return hslToRgb(
    Number(m[1]) / 360,
    Number(m[2]) / 100,
    Math.max(Number(m[3]) / 100, minLightness),
  )
}

interface Sph {
  az: number
  el: number
  dist: number
  tx: number
  ty: number
  tz: number
}

function toSph(pose: CameraPose): Sph {
  const dx = pose.position[0] - pose.target[0]
  const dy = pose.position[1] - pose.target[1]
  const dz = pose.position[2] - pose.target[2]
  const dist = Math.hypot(dx, dy, dz)
  return {
    az: Math.atan2(dx, dz),
    el: Math.asin(dy / dist),
    dist,
    tx: pose.target[0],
    ty: pose.target[1],
    tz: pose.target[2],
  }
}

const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const TWO_PI = Math.PI * 2
/** Kürzeste Winkeldifferenz; bei ±π bewusst positiv (halbe Umrundung in gleicher Richtung). */
const angleDiff = (from: number, to: number) => {
  const d = ((((to - from + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI) - Math.PI
  return d <= -Math.PI + 1e-6 ? Math.PI : d
}

interface BodyData {
  positions: number[]
  quadEdges: number[]
  triangles: number[]
}

/** Dämpft enges Gitter (Gesicht, Hände, Brustwarzen): additiv überlagerte kurze Kanten würden sonst grell. */
function lineDensity(positions: Float32Array, edges: number[]): Float32Array {
  const n = positions.length / 3
  const sum = new Float32Array(n)
  const count = new Float32Array(n)
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const a = edges[i]!
    const b = edges[i + 1]!
    const len = Math.hypot(
      positions[a * 3]! - positions[b * 3]!,
      positions[a * 3 + 1]! - positions[b * 3 + 1]!,
      positions[a * 3 + 2]! - positions[b * 3 + 2]!,
    )
    for (const v of [a, b]) {
      sum[v] = sum[v]! + len
      count[v] = count[v]! + 1
    }
  }
  return sum.map((s, i) => Math.min(1, Math.max(0.3, s / (count[i] || 1) / 0.022)))
}

// ---------- Engine ----------

function createEngine(host: HTMLElement, data: BodyData, getProps: () => BodySceneProps) {
  // Wirft ohne WebGL. Kontextverlust (iOS im Hintergrund) behandelt three selbst inklusive Wiederherstellung.
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%'
  host.appendChild(renderer.domElement)

  // Geometrie: ein Buffer, drei Ebenen
  const positions = new Float32Array(data.positions)
  const normals = vertexNormals(positions, data.triangles)
  const { index, weight } = assignMusclesSoft(positions, normals)
  const shared = {
    position: new Float32BufferAttribute(positions, 3),
    normal: new Float32BufferAttribute(normals, 3),
    aMuscle: new BufferAttribute(index, 1),
    aWeight: new BufferAttribute(weight, 1),
    aDensity: new BufferAttribute(lineDensity(positions, data.quadEdges), 1),
  }
  const makeGeometry = (idx: number[]) => {
    const g = new BufferGeometry()
    for (const [k, v] of Object.entries(shared)) g.setAttribute(k, v)
    g.setIndex(idx)
    return g
  }
  const fillGeo = makeGeometry(data.triangles)
  const lineGeo = makeGeometry(data.quadEdges)

  const primary = cssColor('--primary', 0.55, [1, 0.3, 0.1])
  const gold = cssColor('--gold', 0.56, [1, 0.72, 0.1])
  const heat = new Float32Array(MUSCLE_NAMES.length)
  // Für vec3-Uniforms genügen three Objekte mit x/y/z
  const uniforms = {
    uHeat: { value: heat },
    uActive: { value: -1 },
    uCenter: { value: { x: 0, y: 1, z: 0 } },
    uScanY: { value: 3 },
    uTime: { value: 0 },
    uMotion: { value: 1 },
    uIgnite: { value: 0 },
    uFlash: { value: 0 },
    uDim: { value: 0.5 },
    uColor: { value: { x: primary[0], y: primary[1], z: primary[2] } },
    uGold: { value: { x: gold[0], y: gold[1], z: gold[2] } },
  }

  /** offset > 0 schiebt die Fläche hinter die Linien (gegen Z-Fighting) */
  const mat = (frag: string, additive: boolean, offset = 0) =>
    new ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: frag,
      transparent: additive,
      depthWrite: !additive,
      blending: additive ? AdditiveBlending : NoBlending,
      premultipliedAlpha: additive,
      polygonOffset: offset > 0,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset,
    })
  const fillMat = mat(FILL_FRAG, false, 2)
  const glowMat = mat(GLOW_FRAG, true, 1)
  const lineMat = mat(LINE_FRAG, true)
  const fill = new Mesh(fillGeo, fillMat)
  const glow = new Mesh(fillGeo, glowMat)
  const lines = new LineSegments(lineGeo, lineMat)
  fill.renderOrder = 0
  glow.renderOrder = 1
  lines.renderOrder = 2
  fill.frustumCulled = glow.frustumCulled = lines.frustumCulled = false

  // Funken (Rekord-Blitz)
  const sparkPos = new Float32Array(SPARKS * 3)
  const sparkLife = new Float32Array(SPARKS).fill(1)
  const sparkVel = new Float32Array(SPARKS * 3)
  const sparkTtl = new Float32Array(SPARKS)
  const sparkGeo = new BufferGeometry()
  sparkGeo.setAttribute('position', new BufferAttribute(sparkPos, 3))
  sparkGeo.setAttribute('aLife', new BufferAttribute(sparkLife, 1))
  const sparkUniforms = { uGold: uniforms.uGold, uPx: { value: renderer.getPixelRatio() } }
  const sparks = new Points(
    sparkGeo,
    new ShaderMaterial({
      uniforms: sparkUniforms,
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
    }),
  )
  sparks.frustumCulled = false
  sparks.renderOrder = 3
  sparks.visible = false

  const scene = new Scene()
  scene.add(fill, glow, lines, sparks)
  const camera = new PerspectiveCamera(FOV, 1, 0.05, 40)

  // Größe
  let width = 1
  let height = 1
  const resize = () => {
    width = Math.max(1, host.clientWidth)
    height = Math.max(1, host.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.setViewOffset(width, height, 0, height * VIEW_SHIFT, width, height)
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(host)
  resize()

  // Kamerazustand
  const goalFor = (p: BodySceneProps): Sph => {
    const pose = p.phase === 'tour' && p.active ? cameraPose(p.active) : undefined
    if (pose) return toSph(pose)
    const total = toSph(TOTAL_POSE)
    return p.phase === 'intro' ? { ...total, az: -0.55 } : total
  }
  const keyFor = (p: BodySceneProps) =>
    `${p.phase}|${p.phase === 'tour' && p.active && cameraPose(p.active) ? p.active : ''}`

  const first = getProps()
  let key = keyFor(first)
  let base = goalFor(first)
  let from = base
  let to = base
  let tStart = -10
  let dur = FLIGHT_SEC
  let azExtra = 0
  let phaseStart = 0
  let lit = false
  let ignite = 0
  let scanStart = first.phase === 'intro' ? 0 : -1
  let lastPhase = first.phase
  let flashFired = false
  let flashT = 99
  let flashGate = 0
  let shake = 0

  const fireSparks = (name: string) => {
    const region = MUSCLE_REGIONS[name]
    if (!region) return
    const c = regionCenter(region)
    const dz = region.side === 'front' ? 1 : -1
    for (let i = 0; i < SPARKS; i++) {
      const sx = i % 2 === 0 ? 1 : -1
      const r = () => Math.random() - 0.5
      sparkPos.set([sx * c[0] + r() * 0.1, c[1] + r() * 0.1, c[2] + dz * 0.05 + r() * 0.04], i * 3)
      const speed = 0.2 + Math.random() * 0.65
      sparkVel.set(
        [(sx * 0.6 + r()) * speed, (0.5 + r()) * speed * 0.8, (dz * 0.9 + r() * 0.6) * speed],
        i * 3,
      )
      sparkTtl[i] = 0.9 + Math.random() * 1.0
      sparkLife[i] = 0
    }
    sparks.visible = true
  }

  let raf = 0
  let last = performance.now()
  let timeAcc = 0
  let running = false

  const frame = (nowMs: number) => {
    raf = requestAnimationFrame(frame)
    const p = getProps()
    const dt = Math.min(0.1, Math.max(0, (nowMs - last) / 1000))
    last = nowMs
    timeAcc += dt
    const now = timeAcc
    const reduced = p.reducedMotion

    // Phase / Kamerawechsel
    if (p.phase !== lastPhase) {
      if (p.phase === 'intro') scanStart = now
      phaseStart = now
      lastPhase = p.phase
    }
    const k = keyFor(p)
    if (k !== key) {
      key = k
      from = { ...base, az: base.az + azExtra }
      azExtra = 0
      to = goalFor(p)
      tStart = now
      dur = reduced ? 0 : FLIGHT_SEC
      lit = false
      // Gold gehört zum bisherigen Muskel, nicht zum nächsten
      flashFired = false
      flashGate = 0
    }
    const u = dur === 0 ? 1 : Math.min(1, Math.max(0, (now - tStart) / dur))
    const e = smoother(u)
    base = {
      az: from.az + angleDiff(from.az, to.az) * e,
      el: lerp(from.el, to.el, e),
      dist: lerp(from.dist, to.dist, e) * (1 + 0.14 * Math.sin(Math.PI * u)),
      tx: lerp(from.tx, to.tx, e),
      ty: lerp(from.ty, to.ty, e),
      tz: lerp(from.tz, to.tz, e),
    }
    // Drehung: Intro langsam, Finale eine volle Runde (glockenförmig), sonst Stand
    const sinceFinale = now - phaseStart - FLIGHT_SEC
    let omega = 0
    if (p.phase === 'intro') omega = 0.32
    else if (p.phase === 'finale' && sinceFinale > 0)
      omega =
        sinceFinale < 6.5 ? (TWO_PI / 6.5) * (1 - Math.cos((TWO_PI * sinceFinale) / 6.5)) : 0.12
    if (!reduced) azExtra += omega * dt

    // Muskel zündet, wenn die Kamera (fast) da ist
    const activeIdx =
      p.phase === 'tour' && p.active
        ? MUSCLE_NAMES.indexOf(p.active as (typeof MUSCLE_NAMES)[number])
        : -1
    if (activeIdx >= 0 && !lit && u >= 0.8) {
      lit = true
      ignite = reduced ? 0 : 1
    }
    if (activeIdx < 0) lit = false
    ignite *= Math.exp(-dt * 1.6)

    // Rekord-Blitz: zündet erst, wenn der Muskel leuchtet
    if (p.flash === 'none') flashFired = false
    else if (lit && !flashFired) {
      flashFired = true
      flashT = 0
      if (!reduced) {
        shake = 1
        fireSparks(p.active as string)
      }
    }
    flashT += dt
    flashGate += ((flashFired ? 1 : 0) - flashGate) * (1 - Math.exp(-dt * 8))
    uniforms.uFlash.value = reduced
      ? flashGate
      : (0.45 + 0.55 * Math.exp(-flashT * 2.2)) * flashGate
    shake *= Math.exp(-dt * 5)

    // Wärme je Muskel
    const finale = p.phase === 'finale'
    const speed = reduced ? 1 : 1 - Math.exp(-dt * (finale ? 3 : 7))
    MUSCLE_NAMES.forEach((name, i) => {
      const inten = Math.min(1, Math.max(0, p.intensities[name] ?? 0))
      const target = finale ? (inten > 0 ? 0.25 + 0.75 * inten : 0) : i === activeIdx && lit ? 1 : 0
      heat[i] = (heat[i] ?? 0) + (target - (heat[i] ?? 0)) * speed
    })
    if (activeIdx >= 0 && p.active) {
      const c = regionCenter(MUSCLE_REGIONS[p.active]!)
      uniforms.uCenter.value = { x: c[0], y: c[1], z: c[2] }
    }
    uniforms.uActive.value = activeIdx
    uniforms.uTime.value = reduced ? 0 : now
    uniforms.uMotion.value = reduced ? 0 : 1
    uniforms.uIgnite.value = ignite
    const dimTarget = p.phase === 'tour' ? 0.16 : finale ? 0.2 : 0.5
    uniforms.uDim.value += (dimTarget - uniforms.uDim.value) * (reduced ? 1 : 1 - Math.exp(-dt * 4))
    if (reduced || scanStart < 0) uniforms.uScanY.value = 3
    else {
      const s = (now - scanStart) / SCAN_SEC
      uniforms.uScanY.value = s >= 1 ? 3 : smoother(Math.max(0, s)) * 1.95
      if (s >= 1) scanStart = -1
    }

    // Funken
    if (sparks.visible) {
      let alive = false
      for (let i = 0; i < SPARKS; i++) {
        const l = (sparkLife[i] ?? 1) + dt / (sparkTtl[i] || 1)
        sparkLife[i] = l
        if (l >= 1) continue
        alive = true
        sparkVel[i * 3 + 1] = (sparkVel[i * 3 + 1] ?? 0) - 0.9 * dt
        for (let a = 0; a < 3; a++)
          sparkPos[i * 3 + a] = (sparkPos[i * 3 + a] ?? 0) + (sparkVel[i * 3 + a] ?? 0) * dt
      }
      sparkGeo.attributes.position!.needsUpdate = true
      sparkGeo.attributes.aLife!.needsUpdate = true
      sparks.visible = alive
    }

    // Kamera (Seitenverhältnis schmaler als Handy-Hochformat → weiter weg)
    const fit = Math.max(1, NOMINAL_ASPECT / (width / height))
    const sway = reduced ? 0 : Math.sin(now * 0.5)
    const az = base.az + azExtra + sway * 0.05
    const el = base.el + (reduced ? 0 : Math.sin(now * 0.37) * 0.02)
    const d = base.dist * fit
    const sx = reduced ? 0 : (Math.random() - 0.5) * 0.02 * shake
    const sy = reduced ? 0 : (Math.random() - 0.5) * 0.02 * shake
    camera.position.set(
      base.tx + d * Math.sin(az) * Math.cos(el) + sx,
      base.ty + d * Math.sin(el) + sy,
      base.tz + d * Math.cos(az) * Math.cos(el),
    )
    camera.lookAt(base.tx, base.ty, base.tz)
    renderer.render(scene, camera)
  }

  const start = () => {
    if (running) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }
  const stop = () => {
    running = false
    cancelAnimationFrame(raf)
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  document.addEventListener('visibilitychange', onVisibility)
  if (!document.hidden) start()

  return () => {
    stop()
    document.removeEventListener('visibilitychange', onVisibility)
    ro.disconnect()
    for (const g of [fillGeo, lineGeo, sparkGeo]) g.dispose()
    for (const m of [fillMat, glowMat, lineMat, sparks.material]) m.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    renderer.domElement.remove()
  }
}

// ---------- Komponente ----------

export default function BodyScene(props: BodySceneProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const propsRef = useRef(props)
  const [supported, setSupported] = useState(true)

  useEffect(() => {
    propsRef.current = props
  })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let aborted = false
    let dispose: (() => void) | undefined
    const ctrl = new AbortController()
    fetch(`${import.meta.env.BASE_URL}models/body.json`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`body.json: ${r.status}`)
        return r.json() as Promise<BodyData>
      })
      .then((data) => {
        if (aborted) return
        dispose = createEngine(host, data, () => propsRef.current)
      })
      .catch(() => {
        // Kein WebGL oder Modell nicht ladbar: Szene entfällt, das HUD arbeitet allein weiter
        if (!aborted) setSupported(false)
      })
    return () => {
      aborted = true
      ctrl.abort()
      dispose?.()
    }
  }, [])

  if (!supported) return null
  return (
    <div
      ref={hostRef}
      data-testid="body-scene"
      aria-hidden="true"
      className="absolute inset-0"
      style={{ background: BG }}
    />
  )
}
