import { describe, expect, it } from 'vitest'
import {
  compareLabel,
  deltaLabel,
  e1rm,
  exerciseProgress,
  exerciseVolume,
  formatElapsed,
  nextPrefill,
  proposalFor,
  volumePercent,
} from './workout'

const set = (reps: number, weight_kg: number, is_warmup = false) => ({ reps, weight_kg, is_warmup })

describe('e1rm', () => {
  it('uses Epley', () => {
    expect(e1rm(60, 6)).toBeCloseTo(72)
    expect(e1rm(50, 15)).toBeCloseTo(75)
  })
  it('flattens above 15 reps (Mayhew)', () => {
    expect(e1rm(40, 20)).toBeCloseTo(64.0, 1)
    expect(e1rm(40, 30)).toBeCloseTo(70.27, 1)
    expect(e1rm(40, 30)).toBeLessThan(40 * 2)
  })
  it('adds reps in reserve from RPE', () => {
    expect(e1rm(80, 8, 8)).toBeCloseTo(80 * (1 + 10 / 30))
    expect(e1rm(80, 8, 10)).toBeCloseTo(e1rm(80, 8))
    expect(e1rm(80, 8, 3)).toBeCloseTo(80 * (1 + 12 / 30))
  })
})

describe('exerciseVolume / volumePercent', () => {
  it('ignores warmups', () => {
    expect(exerciseVolume([set(10, 20, true), set(8, 60), set(8, 60)])).toBe(960)
  })
  it('sums seconds for time exercises', () => {
    expect(exerciseVolume([set(30, 0), set(45, 0)], 'time')).toBe(75)
  })
  it('computes percent of last time, null without baseline', () => {
    expect(volumePercent(480, 960)).toBe(50)
    expect(volumePercent(1000, 0)).toBeNull()
  })
})

describe('exerciseProgress', () => {
  it('counts working sets against the plan target', () => {
    expect(exerciseProgress([], 3)).toEqual({ done: 0, target: 3, status: 'open' })
    expect(exerciseProgress([set(10, 20, true), set(8, 60)], 3)).toEqual({
      done: 1,
      target: 3,
      status: 'started',
    })
    expect(exerciseProgress([set(8, 60), set(8, 60), set(8, 60), set(6, 60)], 3).status).toBe('done')
  })
  it('is never done without a target', () => {
    expect(exerciseProgress([set(8, 60)])).toEqual({ done: 1, target: null, status: 'started' })
    expect(exerciseProgress([set(10, 20, true)], 0).status).toBe('open')
  })
})

describe('compareLabel', () => {
  const at = '2026-10-05T08:00:00Z'
  it('names the plan day or the fallback source', () => {
    expect(compareLabel({ source_started_at: at, same_plan_day: true }, 'Tag 2')).toBe(
      'Letztes Mal: Tag 2 · Mo, 05.10.',
    )
    expect(compareLabel({ source_started_at: at, same_plan_day: false }, 'Tag 2')).toBe(
      'Letztes Mal: anderes Training · Mo, 05.10.',
    )
  })
  it('handles missing history', () => {
    expect(compareLabel(undefined, null)).toBe('Noch kein Vergleich')
    expect(compareLabel({ source_started_at: null, same_plan_day: false }, null)).toBe(
      'Noch kein Vergleich',
    )
  })
})

describe('deltaLabel', () => {
  it('compares weight first', () => {
    expect(deltaLabel(set(8, 62.5), set(8, 60))).toEqual({ text: '▲ +2,5 kg', up: true })
    expect(deltaLabel(set(8, 57.5), set(8, 60))).toEqual({ text: '▼ −2,5 kg', up: false })
  })
  it('falls back to reps at equal weight', () => {
    expect(deltaLabel(set(9, 60), set(8, 60))).toEqual({ text: '▲ +1 Wdh', up: true })
    expect(deltaLabel(set(7, 60), set(8, 60))).toEqual({ text: '▼ −1 Wdh', up: false })
    expect(deltaLabel(set(8, 60), set(8, 60))).toEqual({ text: '= gleich', up: false })
  })
  it('handles missing baseline and warmups', () => {
    expect(deltaLabel(set(8, 60), undefined).text).toBe('neu')
    expect(deltaLabel(set(10, 20, true), set(8, 60)).text).toBe('Aufwärmen')
  })
  it('compares seconds for time exercises', () => {
    expect(deltaLabel(set(35, 0), set(30, 0), 'time').text).toBe('▲ +5 s')
  })
})

describe('formatElapsed', () => {
  it('formats hh:mm:ss', () => {
    expect(formatElapsed(3_723_000)).toBe('01:02:03')
    expect(formatElapsed(-5)).toBe('00:00:00')
  })
})

describe('proposalFor', () => {
  it('erhöht bei „increase“ um die Schrittweite und setzt die Untergrenze', () => {
    const p = proposalFor({ kind: 'increase', weight_kg: 80, reps: 8 }, 'weight', 2.5)
    expect(p).toMatchObject({ weight: 82.5, reps: 8 })
    expect(p.reason).toContain('+2,5 kg')
  })

  it('verringert bei assisted die Unterstützung und geht nicht unter 0', () => {
    const p = proposalFor({ kind: 'increase', weight_kg: 1.25, reps: 8 }, 'assisted', 2.5)
    expect(p.weight).toBe(0)
    expect(p.reason).toContain('−2,5 kg')
  })

  it('behält das Gewicht bei „reps“ und „hold“', () => {
    expect(proposalFor({ kind: 'reps', weight_kg: 80, reps: 9 }, 'weight', 2.5)).toMatchObject({
      weight: 80,
      reps: 9,
    })
    const hold = proposalFor({ kind: 'hold', weight_kg: 80, reps: 12 }, 'weight', 2.5)
    expect(hold.weight).toBe(80)
    expect(hold.reason).toContain('halten')
  })
})

describe('nextPrefill', () => {
  const prev = [
    { reps: 8, weight_kg: 95 },
    { reps: 7, weight_kg: 95 },
    { reps: 10, weight_kg: 80 },
  ]
  it('nimmt ohne heutige Sätze den ersten Satz vom letzten Mal', () => {
    expect(nextPrefill(prev, [])).toEqual({ reps: 8, weight_kg: 95 })
  })
  it('führt die heutige Abweichung im nächsten Satz fort', () => {
    expect(nextPrefill(prev, [{ reps: 8, weight_kg: 100 }])).toEqual({ reps: 7, weight_kg: 100 })
    const today = [
      { reps: 8, weight_kg: 95 },
      { reps: 7, weight_kg: 97.5 },
    ]
    expect(nextPrefill(prev, today)).toEqual({ reps: 10, weight_kg: 82.5 })
  })
  it('bleibt ohne Abweichung beim letzten Mal', () => {
    expect(nextPrefill(prev, [{ reps: 9, weight_kg: 95 }])).toEqual({ reps: 7, weight_kg: 95 })
  })
  it('fällt ohne Vergleichssatz auf den letzten Satz von heute zurück', () => {
    expect(nextPrefill([], [{ reps: 5, weight_kg: 60 }])).toEqual({ reps: 5, weight_kg: 60 })
    expect(nextPrefill([], [])).toBeUndefined()
  })
})
