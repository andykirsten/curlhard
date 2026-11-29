import body from '../../../public/models/body.json'
import {
  assignMuscles,
  cameraPose,
  MUSCLE_NAMES,
  MUSCLE_REGIONS,
  vertexNormals,
} from './muscleRegions'

const index = assignMuscles(body.positions, vertexNormals(body.positions, body.triangles))
const verticesOf = (muscle: number) => [...index.keys()].filter((i) => index[i] === muscle)

describe('muscleRegions', () => {
  it('kennt genau die 13 Muskelgruppen', () => {
    expect(MUSCLE_NAMES).toHaveLength(13)
    expect(Object.keys(MUSCLE_REGIONS).sort()).toEqual([...MUSCLE_NAMES].sort())
  })

  it.each(MUSCLE_NAMES.map((name, i) => [name, i] as const))(
    '%s trifft das Mesh auf der richtigen Seite',
    (name, i) => {
      const hits = verticesOf(i)
      expect(hits.length).toBeGreaterThanOrEqual(80)
      // beide Körperhälften leuchten
      const right = hits.filter((v) => body.positions[v * 3]! > 0).length
      expect(Math.abs(right / hits.length - 0.5)).toBeLessThan(0.1)
      const region = MUSCLE_REGIONS[name]!
      if (!region.bothSides) {
        const meanZ = hits.reduce((s, v) => s + body.positions[v * 3 + 2]!, 0) / hits.length
        if (region.side === 'front') expect(meanZ).toBeGreaterThan(-0.02)
        else expect(meanZ).toBeLessThan(0)
      }
    },
  )

  it.each(MUSCLE_NAMES)('liefert für %s eine Kamerapose von der passenden Seite', (name) => {
    const pose = cameraPose(name)!
    const dz = pose.position[2] - pose.target[2]
    expect(Math.sign(dz)).toBe(MUSCLE_REGIONS[name]!.side === 'front' ? 1 : -1)
  })

  it('liefert für unbekannte Gruppen keine Pose', () => {
    expect(cameraPose('Nacken')).toBeUndefined()
    expect(cameraPose('constructor')).toBeUndefined()
  })
})
