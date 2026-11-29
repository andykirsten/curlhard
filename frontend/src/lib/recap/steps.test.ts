import { describe, expect, it } from 'vitest'
import type { RecapMuscle, RecapPr, SessionRecap } from '@/api'
import { buildSteps, topPrs } from './steps'

const muscle = (name: string, primary: boolean) => ({ name, primary }) as RecapMuscle
const recap = (total_sets: number, muscles: RecapMuscle[]) =>
  ({ total_sets, muscles }) as SessionRecap
const label = (r: SessionRecap) =>
  buildSteps(r).map((s) => (s.kind === 'muscle' ? s.muscle.name : s.kind))

describe('buildSteps', () => {
  it('führt vom Intro über die Hauptmuskeln in API-Reihenfolge ins Finale', () => {
    const r = recap(7, [muscle('Rücken', true), muscle('Brust', true), muscle('Bizeps', false)])
    expect(label(r)).toEqual(['intro', 'Rücken', 'Brust', 'finale'])
  })

  it('zeigt ohne Arbeitssätze nur das Intro', () => {
    expect(label(recap(0, []))).toEqual(['intro'])
  })

  it('behält das Finale, wenn Sätze keinem Muskel zugeordnet sind', () => {
    expect(label(recap(3, []))).toEqual(['intro', 'finale'])
  })
})

describe('topPrs', () => {
  const pr = (kind: RecapPr['kind'], reps: number | null, value: number, name = 'Bankdrücken') =>
    ({ exercise_name: name, kind, reps, value }) satisfies RecapPr

  it('behält je Übung und Rekordart den höchsten Wert, e1RM zuerst', () => {
    const result = topPrs([
      pr('nrm', 5, 100),
      pr('nrm', 1, 100),
      pr('e1rm', null, 116),
      pr('nrm', 1, 105),
      pr('e1rm', null, 122),
      pr('reps', 9, 9, 'Klimmzüge'),
      pr('reps', 11, 11, 'Klimmzüge'),
    ])
    expect(result.map((p) => [p.kind, p.value])).toEqual([
      ['e1rm', 122],
      ['nrm', 105],
      ['nrm', 100],
      ['reps', 11],
    ])
  })
})
