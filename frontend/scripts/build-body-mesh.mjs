// Einmal-Skript: wandelt das MakeHuman-Basemesh (CC0, siehe public/models/LICENSE.md) in public/models/body.json um.
// Nur Parsen, keine Ausführung von Fremdcode. Die Rohdateien werden nicht eingecheckt.
//
// Aufruf (aus frontend/):
//   node scripts/build-body-mesh.mjs <base.obj> <ziel.json> [--group body] [--target datei.target=gewicht ...]
//
// Die Targets (MakeHuman-Morph-Dateien, ebenfalls CC0) formen das neutrale Basemesh zu einem muskulösen Mann.
import { readFileSync, writeFileSync } from 'node:fs'

const HEIGHT = 1.8 // Körpergröße in Modell-Metern
const DECIMALS = 4

const args = process.argv.slice(2)
const [objPath, outPath] = args
if (!objPath || !outPath) {
  console.error('Aufruf: node scripts/build-body-mesh.mjs <base.obj> <ziel.json> [--group body] [--target datei=gewicht ...]')
  process.exit(1)
}
let group = 'body'
const targets = []
for (let i = 2; i < args.length; i++) {
  if (args[i] === '--group') group = args[++i]
  else if (args[i] === '--target') {
    const [file, w] = args[++i].split('=')
    targets.push({ file, weight: Number(w) })
  }
}

// --- OBJ lesen (nur v, g, f) ---
const verts = []
const quads = []
let current = ''
for (const line of readFileSync(objPath, 'utf8').split('\n')) {
  if (line.startsWith('v ')) {
    const [, x, y, z] = line.trim().split(/\s+/)
    verts.push([Number(x), Number(y), Number(z)])
  } else if (line.startsWith('g ')) {
    current = line.trim().split(/\s+/)[1]
  } else if (line.startsWith('f ') && current === group) {
    const idx = line.trim().split(/\s+/).slice(1).map((t) => Number(t.split('/')[0]) - 1)
    if (idx.length !== 4) throw new Error(`Keine Quad-Fläche in Gruppe ${group}: ${line}`)
    quads.push(idx)
  }
}

// --- Targets anwenden: Zeilen "index dx dy dz", Kommentare mit # ---
for (const { file, weight } of targets) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue
    const [i, dx, dy, dz] = line.trim().split(/\s+/).map(Number)
    verts[i][0] += dx * weight
    verts[i][1] += dy * weight
    verts[i][2] += dz * weight
  }
}

// --- nur genutzte Vertices behalten und neu indizieren ---
const remap = new Map()
const used = []
for (const q of quads) {
  for (const i of q) {
    if (!remap.has(i)) {
      remap.set(i, used.length)
      used.push(verts[i])
    }
  }
}
const faces = quads.map((q) => q.map((i) => remap.get(i)))

// --- normalisieren: Füße auf y=0, Höhe 1.8, x zentriert, z auf die Rumpfmitte (Hände ragen sonst nach vorn und verschieben die Mitte) ---
const min = [Infinity, Infinity, Infinity]
const max = [-Infinity, -Infinity, -Infinity]
for (const v of used) {
  for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], v[a])
    max[a] = Math.max(max[a], v[a])
  }
}
const scale = HEIGHT / (max[1] - min[1])
const cx = (min[0] + max[0]) / 2
const torso = used.filter((v) => {
  const y = (v[1] - min[1]) * scale
  return y > 1.0 && y < 1.4 && Math.abs((v[0] - cx) * scale) < 0.15
})
const cz = (Math.min(...torso.map((v) => v[2])) + Math.max(...torso.map((v) => v[2]))) / 2
const round = (n) => Number(n.toFixed(DECIMALS))
const positions = []
for (const v of used) positions.push(round((v[0] - cx) * scale), round((v[1] - min[1]) * scale), round((v[2] - cz) * scale))

// --- Kanten der Originalflächen (dedupliziert) und Dreiecke für die Füllung ---
const edgeKeys = new Set()
const quadEdges = []
const triangles = []
for (const [a, b, c, d] of faces) {
  for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) {
    const key = p < q ? `${p}_${q}` : `${q}_${p}`
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key)
      quadEdges.push(p, q)
    }
  }
  triangles.push(a, b, c, a, c, d)
}

// --- Asserts ---
const n = positions.length / 3
const allIdx = [...quadEdges, ...triangles]
if (!(n > 0)) throw new Error('Keine Vertices')
if (allIdx.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) throw new Error('Ungültiger Index')
const ys = positions.filter((_, i) => i % 3 === 1)
const h = Math.max(...ys) - Math.min(...ys)
if (Math.abs(h - HEIGHT) > 0.01 || Math.min(...ys) !== 0) throw new Error(`Höhe ${h} ≠ ${HEIGHT}`)

writeFileSync(outPath, JSON.stringify({ positions, quadEdges, triangles }))
console.log(`${n} Vertices, ${quadEdges.length / 2} Kanten, ${triangles.length / 3} Dreiecke, Höhe ${h.toFixed(3)} -> ${outPath}`)
