import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { RecapMuscle, SessionRecap } from '@/api'
import type { BodySceneProps } from './BodyScene'
import { RecapHud } from './RecapHud'

// jsdom hat kein WebGL: die Szene zeigt nur, was die Regie ihr übergibt
vi.mock('./BodyScene', () => ({
  default: (p: BodySceneProps) => (
    <output data-testid="scene">{`${p.phase} ${p.active ?? '-'} ${p.flash}`}</output>
  ),
}))

const muscle = (name: string, over: Partial<RecapMuscle> = {}): RecapMuscle => ({
  muscle_group_id: name.length,
  name,
  primary: true,
  sets: 3,
  intensity: 1,
  volume_kg: 2400,
  volume_delta_pct: 8,
  top_set: { reps: 8, weight_kg: 100 },
  top_set_exercise: 'Bankdrücken',
  best_e1rm: 126.67,
  e1rm_delta_pct: 3.2,
  exercises: ['Bankdrücken'],
  prs: [],
  ...over,
})

const recap: SessionRecap = {
  session_id: 1,
  started_at: '2026-11-29T10:00:00Z',
  finished_at: '2026-11-29T11:05:00Z',
  duration_sec: 3900,
  title: 'Push',
  total_volume_kg: 5400,
  total_sets: 9,
  pr_count: 4,
  muscles: [
    muscle('Brust', {
      prs: [
        { exercise_name: 'Bankdrücken', kind: 'nrm', reps: 5, value: 95 },
        { exercise_name: 'Bankdrücken', kind: 'e1rm', reps: null, value: 120 },
        { exercise_name: 'Bankdrücken', kind: 'nrm', reps: 5, value: 100 },
        { exercise_name: 'Bankdrücken', kind: 'e1rm', reps: null, value: 126.67 },
      ],
    }),
    muscle('Bauch', {
      volume_kg: 0,
      volume_delta_pct: null,
      top_set: null,
      top_set_exercise: null,
      best_e1rm: null,
      e1rm_delta_pct: null,
      exercises: ['Unterarmstütz'],
    }),
    muscle('Rücken', {
      volume_delta_pct: null,
      e1rm_delta_pct: null,
      top_set: { reps: 12, weight_kg: 0 },
      top_set_exercise: 'Klimmzüge',
      best_e1rm: null,
      volume_kg: 0,
    }),
    muscle('Trizeps', { primary: false }),
  ],
}

const setup = (data: SessionRecap = recap) => {
  const onClose = vi.fn()
  render(<RecapHud recap={data} onClose={onClose} />)
  return { onClose, user: userEvent.setup() }
}
const heading = () => screen.getByRole('heading').textContent
const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('button', { name }))

describe('RecapHud', () => {
  it('blättert mit „Weiter“ durch die Hauptmuskeln und zeigt Rekorde nur dort, wo es welche gibt', async () => {
    const { user } = setup()
    expect(heading()).toBe('Training abgeschlossen')
    expect(await screen.findByTestId('scene')).toHaveTextContent('intro - none')
    expect(screen.queryByText('Neuer Rekord')).toBeNull()

    await click(user, 'Weiter')
    expect(heading()).toBe('Brust')
    expect(screen.getByTestId('scene')).toHaveTextContent('tour Brust pr')
    expect(screen.getByText('Neuer Rekord')).toBeInTheDocument()
    // je Rekordart nur der höchste Wert, der Rest wird gezählt (wie pr_count)
    expect(screen.getByText('126,67 kg')).toBeInTheDocument()
    expect(screen.getByText('100 kg')).toBeInTheDocument()
    expect(screen.queryByText('95 kg')).toBeNull()
    expect(screen.getByText('+ 2 weitere Rekorde')).toBeInTheDocument()
    expect(screen.getByText('+8 %')).toBeInTheDocument()

    await click(user, 'Weiter')
    expect(heading()).toBe('Bauch')
    expect(screen.getByTestId('scene')).toHaveTextContent('tour Bauch none')
    expect(screen.queryByText('Neuer Rekord')).toBeNull()
    // nur Halteübungen: weder „0 kg“ noch leere Kacheln
    for (const label of ['Volumen', 'Top-Satz', 'e1RM'])
      expect(screen.queryByText(label)).toBeNull()

    await click(user, 'Weiter')
    expect(heading()).toBe('Rücken')
    // Körpergewicht ohne Last: Wiederholungen statt „0 kg × 12“
    const topSet = screen.getByText('Top-Satz').nextElementSibling
    expect(topSet).toHaveTextContent('12 Wdh.')
    expect(topSet).not.toHaveTextContent('kg')
    expect(screen.queryByText('Volumen')).toBeNull()

    // der Nebenmuskel bekommt keinen Stopp
    await click(user, 'Weiter')
    expect(heading()).toBe('Starke Leistung')
  })

  it('springt mit „Überspringen“ ins Finale, startet mit „Nochmal“ neu und schließt mit „Fertig“', async () => {
    const { user, onClose } = setup()
    await click(user, 'Überspringen')
    expect(heading()).toBe('Starke Leistung')
    expect(await screen.findByTestId('scene')).toHaveTextContent('finale - none')
    expect(screen.queryByRole('button', { name: 'Überspringen' })).toBeNull()
    await click(user, 'Nochmal')
    expect(heading()).toBe('Training abgeschlossen')
    await click(user, 'Überspringen')
    await click(user, 'Fertig')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('macht pro Tippen oder Tastendruck genau einen Schritt', async () => {
    const { user, onClose } = setup()
    const step = () => screen.getByRole('progressbar').getAttribute('aria-valuenow')

    await user.click(screen.getByTestId('recap-tap'))
    expect(step()).toBe('2')
    screen.getByRole('button', { name: 'Weiter' }).focus()
    await user.keyboard(' ')
    expect(step()).toBe('3')
    await user.keyboard('{Enter}')
    expect(step()).toBe('4')
    await user.keyboard('{ArrowLeft}')
    expect(step()).toBe('3')
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard(' ')
    expect(step()).toBe('4')
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(step()).toBe('5')
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('schließt nicht, wenn ein Doppeltipp auf „Weiter“ ins Finale führt', async () => {
    const { user, onClose } = setup({ ...recap, muscles: [] })
    await user.dblClick(screen.getByRole('button', { name: 'Weiter' }))
    expect(heading()).toBe('Starke Leistung')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('zeigt ohne Arbeitssätze nur den Hinweis und „Fertig“', () => {
    setup({ ...recap, total_sets: 0, total_volume_kg: 0, pr_count: 0, muscles: [] })
    expect(screen.getByText('Keine Arbeitssätze erfasst')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fertig' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Weiter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Überspringen' })).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
