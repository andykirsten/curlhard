import type { RecapMuscle, RecapPr, SessionRecap } from '@/api'

export type Step = { kind: 'intro' } | { kind: 'muscle'; muscle: RecapMuscle } | { kind: 'finale' }

/** Regie des Resümees: Intro → ein Stopp je Hauptmuskel (Reihenfolge der API) → Finale. */
export function buildSteps(recap: SessionRecap): Step[] {
  // Ohne Arbeitssätze gibt es nichts zu zeigen. Nicht an `muscles` festmachen:
  // Sätze von Übungen ohne Muskelgruppe zählen trotzdem.
  if (recap.total_sets === 0) return [{ kind: 'intro' }]
  return [
    { kind: 'intro' },
    ...recap.muscles.filter((m) => m.primary).map((muscle): Step => ({ kind: 'muscle', muscle })),
    { kind: 'finale' },
  ]
}

const PR_RANK = { e1rm: 0, nrm: 1, reps: 2 } as const

/**
 * Die Rekorde für die KPI-Karte: je Übung, Art und Wiederholungszahl nur der höchste Wert
 * (steigende Sätze brechen denselben Rekord mehrfach), e1RM zuerst. Bei der
 * Wiederholungs-Bestmarke ist die Wiederholungszahl selbst der Wert.
 */
export function topPrs(prs: readonly RecapPr[]): RecapPr[] {
  const best = new Map<string, RecapPr>()
  for (const pr of prs) {
    const key = `${pr.exercise_name}|${pr.kind}|${pr.kind === 'nrm' ? pr.reps : ''}`
    const known = best.get(key)
    if (!known || pr.value > known.value) best.set(key, pr)
  }
  return [...best.values()].sort(
    (a, b) => PR_RANK[a.kind] - PR_RANK[b.kind] || (a.reps ?? 0) - (b.reps ?? 0),
  )
}
