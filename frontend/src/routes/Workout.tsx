import * as Dialog from '@radix-ui/react-dialog'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Check, Flame, MoreHorizontal, Plus, TrendingUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  getGetSessionDetailQueryKey,
  getGetSessionPreviousQueryKey,
  useAddSessionExercise,
  useAddSet,
  useApplySessionToPlan,
  useDeleteSession,
  useDeleteSessionExercise,
  useDeleteSet,
  useExerciseSummary,
  useFinishSession,
  useGetAppConfig,
  useGetNote,
  useGetSessionDetail,
  useGetSessionPrevious,
  useListExercises,
  useOrderSessionExercises,
  usePutNote,
  useUpdateSession,
  useUpdateSessionExercise,
  useUpdateSet,
  type ExerciseRead,
  type LastSet,
  type SessionExerciseRead,
  type SessionRead,
  type SetRead,
  type Suggestion,
} from '@/api'
import { ApiError } from '@/api/fetcher'
import { ExercisePicker } from '@/components/ExercisePicker'
import { EmptyState, ErrorState, PageHeader, Spinner } from '@/components/Layout'
import { SetEntry, type SetValues } from '@/components/SetEntry'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { Sheet } from '@/components/ui/sheet'
import { ExercisePeekSheet } from '@/components/workout/ExercisePeekSheet'
import { ExerciseStrip } from '@/components/workout/ExerciseStrip'
import { KlimentOverlay } from '@/components/workout/KlimentOverlay'
import { PlateSheet } from '@/components/workout/PlateSheet'
import { InputDock } from '@/components/workout/InputDock'
import { SetTable, type ActiveRow } from '@/components/workout/SetTable'
import { VolumeBar } from '@/components/workout/VolumeBar'
import { WorkoutHeader } from '@/components/workout/WorkoutHeader'
import { plateLoad, plateSummary } from '@/lib/plates'
import { errorMessage, OFFLINE_MESSAGE } from '@/lib/query'
import { useBarWeight } from '@/lib/useBarWeight'
import { kindFields, kindOf, type SetKind, type SetType } from '@/lib/setKind'
import { groupRuns } from '@/lib/superset'
import { warmupSets } from '@/lib/warmup'
import { formatWeight } from '@/lib/weight'
import {
  compareLabel,
  e1rm,
  exerciseProgress,
  exerciseVolume,
  nextPrefill,
  proposalFor,
} from '@/lib/workout'
import { useActiveSession } from '@/stores/activeSession'
import { useSettings } from '@/stores/settings'

// Prellende Doppeltipps auf „Satz abhaken“ ignorieren. Modulweit, weil ExerciseFocus beim
// Übungswechsel (Supersatz) neu gemountet wird und der zweite Tipp sonst die nächste Übung träfe.
// Jede andere Berührung dazwischen hebt die Sperre auf: dann ist der nächste Satz Absicht.
const DOUBLE_TAP_MS = 350
let lastLogAt = 0
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!(e.target as Element | null)?.closest?.('[data-log-submit]')) lastLogAt = 0
    },
    true,
  )
}

interface RecordMomentData {
  exercise: string
  records: number[]
  setNumber: number
  weight: number
  reps: number
  e1: number
  /** Zuwachs zum bisherigen Bestwert (e1RM), falls bekannt */
  gain: number | null
}

/** Vollbild-Moment bei neuem Rekord (Design „Rekord-Moment“). */
function RecordMoment({ data, onClose }: { data: RecordMomentData; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="safe-top safe-bottom fixed inset-0 z-50 flex flex-col justify-between bg-primary p-6 text-primary-foreground [--safe-min-b:1.5rem] [--safe-min-t:1.5rem]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(135deg, rgba(0,0,0,0.08) 0 24px, transparent 24px 48px)',
          }}
        >
          <Dialog.Title className="text-sm font-semibold uppercase tracking-widest opacity-80">
            Neuer Rekord · {data.exercise}
          </Dialog.Title>
          <div>
            <p aria-hidden className="font-display text-7xl uppercase leading-none">
              Neuer
              <br />
              Rekord
            </p>
            <p className="mt-6 text-sm font-bold uppercase tracking-[0.16em] opacity-80">
              Satz {data.setNumber}
            </p>
            <p className="mt-1 font-display text-5xl tabular-nums">
              {formatWeight(data.weight)} kg × {data.reps}
            </p>
            <p className="mt-2 text-lg tabular-nums opacity-90">
              e1RM {formatWeight(Math.round(data.e1 * 10) / 10)} kg
              {data.gain != null && data.gain > 0 && (
                <> · +{formatWeight(Math.round(data.gain * 10) / 10)} kg zum Bestwert</>
              )}
              {' · '}
              {data.records.map((n) => `${n}RM`).join(' · ')}
            </p>
          </div>
          <Button variant="secondary" size="lg" className="h-14 w-full uppercase" onClick={onClose}>
            Weiter pumpen
          </Button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function PermanentNote({ exerciseId }: { exerciseId: number }) {
  const { data } = useGetNote(exerciseId)
  const put = usePutNote()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Textarea
      aria-label="Dauerhaftes Memo"
      placeholder="Dauerhaftes Memo (z. B. Sitzeinstellung)"
      rows={2}
      value={draft ?? data?.note ?? ''}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft != null && draft !== (data?.note ?? '')) {
          put.mutate(
            { exerciseId, data: { note: draft } },
            {
              onSuccess: () => setDraft(null),
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      }}
    />
  )
}

/** Session-Notiz: speichert beim Verlassen des Feldes, wenn sich der Text geändert hat. */
function SessionNote({ session }: { session: SessionRead }) {
  const queryClient = useQueryClient()
  const update = useUpdateSession()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Textarea
      aria-label="Session-Notiz"
      placeholder="Notiz zur Session"
      rows={2}
      value={draft ?? session.note ?? ''}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft != null && draft !== (session.note ?? '')) {
          update.mutate(
            { sessionId: session.id, data: { note: draft } },
            {
              onSuccess: async () => {
                await queryClient.invalidateQueries({
                  queryKey: getGetSessionDetailQueryKey(session.id),
                })
                setDraft(null)
              },
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      }}
    />
  )
}

function ExerciseFocus({
  se,
  index,
  total,
  nextName,
  exercise,
  restSec,
  prevSets,
  prevLabel,
  suggestion,
  group,
  recordsBySet,
  onRecords,
  onRecordMoment,
  onGo,
  onAddExercise,
  onEditExercises,
  session,
}: {
  se: SessionExerciseRead
  index: number
  total: number
  nextName: string | null
  exercise: ExerciseRead | undefined
  restSec: number
  /** Arbeitssätze des letzten Trainings desselben Plantags, Index = Arbeitssatz-Nr. - 1 */
  prevSets: LastSet[]
  /** Herkunft der Vergleichswerte, z. B. „Letztes Mal: Tag 2 · Mo, 05.10.“ */
  prevLabel: string
  /** Progressions-Vorschlag des Backends (nur mit Plan-Übung und Historie) */
  suggestion: Suggestion | null
  /** Supersatz: Rundenlogik (Rest erst nach der letzten Übung der Gruppe) */
  group: { label: string; midRound: boolean; restSec: number; advance: () => void } | null
  recordsBySet: Record<number, number[]>
  onRecords: (setId: number, records: number[]) => void
  onRecordMoment: (moment: RecordMomentData) => void
  onGo: (delta: 1 | -1) => void
  onAddExercise: () => void
  onEditExercises: () => void
  session: SessionRead
}) {
  const queryClient = useQueryClient()
  const weightStep = useSettings((s) => s.weightStep)
  const plates = useSettings((s) => s.plates)
  const startRest = useActiveSession((s) => s.startRest)
  const key = getGetSessionDetailQueryKey(session.id)
  const addSet = useAddSet()
  const updateSet = useUpdateSet()
  const deleteSet = useDeleteSet()
  const updateSe = useUpdateSessionExercise()
  const deleteSe = useDeleteSessionExercise()
  const summary = useExerciseSummary(se.exercise_id)
  const note = useGetNote(se.exercise_id)
  const loadType = exercise?.load_type ?? 'weight'
  const finished = session.finished_at != null
  const name = exercise?.name ?? `Übung ${se.exercise_id}`

  const [notesOpen, setNotesOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [peekOpen, setPeekOpen] = useState(false)
  const [editing, setEditing] = useState<SetRead | null>(null)
  const [platesOpen, setPlatesOpen] = useState(false)
  // Arbeitsgewicht, für das Aufwärmsätze vorgeschlagen werden (null = kein Vorschlag aktiv)
  const [warmupTarget, setWarmupTarget] = useState<number | null>(null)
  const [warmupHidden, setWarmupHidden] = useState(false)
  const { bar, setting } = useBarWeight(se.exercise_id, loadType === 'weight')

  const working = se.sets.filter((s) => !s.is_warmup)
  const fallback = summary.data?.last_session?.best_set
  const source = nextPrefill(prevSets, working)
  // Vorschlag nur für den ersten Arbeitssatz; Tap auf den Chip stellt die alten Werte wieder her
  const [declined, setDeclined] = useState(false)
  const proposal =
    suggestion && !finished && working.length === 0 && !declined
      ? proposalFor(suggestion, loadType, weightStep)
      : null
  const prefill = proposal
    ? { reps: proposal.reps, weight: proposal.weight }
    : source
      ? { reps: source.reps, weight: source.weight_kg }
      : { reps: fallback?.reps ?? 8, weight: fallback?.weight_kg ?? 20 }

  // Aufwärmen: nur vor dem ersten Arbeitssatz; danach wird das Zielgewicht vorbelegt
  const canWarmup = loadType === 'weight' && !finished && working.length === 0
  const warmupPlan =
    canWarmup && warmupTarget != null ? warmupSets(warmupTarget, bar, weightStep) : []
  const warmupsDone = se.sets.length - working.length
  const nextWarmup = warmupHidden ? undefined : warmupPlan[warmupsDone]
  const start = nextWarmup
    ? { reps: nextWarmup.reps, weight: nextWarmup.weight_kg, warmup: true }
    : { reps: prefill.reps, weight: warmupTarget ?? prefill.weight, warmup: false }

  // Dock-Werte: werden nach jedem Satz neu vorbelegt. Treffen Vergleichsdaten erst später ein,
  // nur solange noch nichts von Hand verstellt wurde.
  const stepKey = `${se.id}:${se.sets.length}:${warmupTarget ?? ''}`
  const dataKey = `${prevSets.length}:${fallback ? 1 : 0}`
  const [seed, setSeed] = useState({ step: stepKey, data: dataKey })
  const [touched, setTouched] = useState(false)
  const [weight, setWeight] = useState(start.weight)
  const [reps, setReps] = useState(start.reps)
  const [warmup, setWarmup] = useState(start.warmup)
  const [setType, setSetType] = useState<SetType>('normal')
  const kind: SetKind = warmup ? 'warmup' : setType
  const [rpe, setRpe] = useState<number | null>(null)
  if (seed.step !== stepKey || seed.data !== dataKey) {
    const stepChanged = seed.step !== stepKey
    setSeed({ step: stepKey, data: dataKey })
    if (stepChanged || !touched) {
      setWeight(start.weight)
      setReps(start.reps)
      setWarmup(start.warmup)
    }
    if (stepChanged) {
      setTouched(false)
      setSetType('normal')
      setRpe(null)
    }
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const showError = (e: unknown) => toast.error(errorMessage(e))

  const log = async (v: SetValues) => {
    if (Date.now() - lastLogAt < DOUBLE_TAP_MS) return
    lastLogAt = Date.now()
    const tempId = -Date.now()
    const bestBefore = summary.data?.e1rm ?? null
    const setNumber = working.length + 1
    // Laufende Refetches abbrechen, damit ein veralteter Stand den Optimistic Update nicht überschreibt
    await queryClient.cancelQueries({ queryKey: key })
    // Optimistic Update: Satz erscheint sofort, Timer startet ohne auf den Server zu warten
    queryClient.setQueryData<SessionRead>(key, (old) =>
      old
        ? {
            ...old,
            exercises: old.exercises.map((e) =>
              e.id === se.id
                ? {
                    ...e,
                    sets: [
                      ...e.sets,
                      {
                        id: tempId,
                        session_exercise_id: se.id,
                        exercise_id: se.exercise_id,
                        set_number: e.sets.length + 1,
                        rest_sec: null,
                        completed_at: new Date().toISOString(),
                        records: [],
                        ...v,
                      },
                    ],
                  }
                : e,
            ),
          }
        : old,
    )
    if (!v.is_warmup && !session.finished_at) {
      // Supersatz: Pause erst nach der letzten Übung der Runde, davor direkt zur nächsten Übung
      if (!group?.midRound) startRest(group?.restSec ?? restSec)
      group?.advance()
    }
    setWarmup(false)
    setSetType('normal')
    addSet.mutate(
      { seId: se.id, data: v },
      {
        onSuccess: (saved) => {
          if (saved.records.length > 0) {
            const e1 = e1rm(v.weight_kg, v.reps, v.rpe)
            onRecords(saved.id, saved.records)
            onRecordMoment({
              exercise: name,
              records: saved.records,
              setNumber,
              weight: v.weight_kg,
              reps: v.reps,
              e1,
              gain: bestBefore != null ? e1 - bestBefore : null,
            })
            toast.success(`Neuer Rekord: ${saved.records.map((n) => `${n}RM`).join(', ')}`)
          }
        },
        onError: (e) => {
          // Nur den optimistischen Satz entfernen, andere noch ausstehende Sätze bleiben erhalten
          queryClient.setQueryData<SessionRead>(key, (old) =>
            old
              ? {
                  ...old,
                  exercises: old.exercises.map((x) =>
                    x.id === se.id ? { ...x, sets: x.sets.filter((s) => s.id !== tempId) } : x,
                  ),
                }
              : old,
          )
          const detail =
            loadType === 'time' ? `${v.reps} s` : `${v.reps} × ${formatWeight(v.weight_kg)} kg`
          toast.error(`Satz nicht gespeichert (${detail}): ${errorMessage(e)}`)
        },
        onSettled: refresh,
      },
    )
  }

  const active: ActiveRow | null = finished
    ? null
    : {
        number: working.length + 1,
        reps,
        weight_kg: loadType === 'time' ? 0 : weight,
        is_warmup: warmup,
        set_type: setType,
        prev: kind !== 'normal' ? undefined : prevSets[working.length],
      }

  // Wischen wechselt die Übung (horizontal, > 60 px)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  // Desktop/Tablet mit Tastatur: ←/→ wechseln die Übung (nicht in Eingabefeldern, Tab-Leiste oder Dialogen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable], [role="tablist"]')) return
      if (document.querySelector('[role="dialog"]')) return
      onGo(e.key === 'ArrowRight' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onGo])

  const volumeToday = exerciseVolume(se.sets, loadType)
  const volumeLast = exerciseVolume(prevSets, loadType)
  const memo = note.data?.note?.trim()

  return (
    <div>
      <VolumeBar
        exercise={name}
        today={volumeToday}
        last={volumeLast}
        unit={loadType === 'time' ? 's' : 'kg'}
      />
      {/* Wischgeste nur hier: Dock und Sheets liegen außerhalb, dort wechselt Wischen nicht die Übung */}
      <section
        aria-label="Übung"
        className="touch-pan-y border-t px-5 pt-3"
        onPointerDown={(e) => {
          swipe.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerCancel={() => {
          swipe.current = null
        }}
        onPointerUp={(e) => {
          const start = swipe.current
          swipe.current = null
          if (!start) return
          const dx = e.clientX - start.x
          const dy = e.clientY - start.y
          if (Math.abs(dx) > 60 && Math.abs(dy) < 40) onGo(dx < 0 ? 1 : -1)
        }}
      >
        {/* -my-3 py-3: 44 px Trefferfläche ohne zusätzliche Höhe */}
        <div className="flex items-center justify-between gap-3 text-[13px] font-semibold text-muted-foreground">
          {index > 0 ? (
            <button
              type="button"
              aria-label="Vorherige Übung"
              className="-my-3 py-3"
              onClick={() => onGo(-1)}
            >
              ‹ Übung {index + 1} / {total}
            </button>
          ) : (
            <span>
              Übung {index + 1} / {total}
            </span>
          )}
          {nextName ? (
            <button
              type="button"
              className="-my-3 truncate py-3 text-right"
              onClick={() => onGo(1)}
            >
              Danach: {nextName}
            </button>
          ) : (
            !finished && (
              <button type="button" className="-my-3 py-3" onClick={onAddExercise}>
                + Übung hinzufügen
              </button>
            )
          )}
        </div>
        <div className="mt-1 flex items-start justify-between gap-2">
          <h2
            className="min-w-0 hyphens-auto break-words font-display text-[44px] uppercase leading-none"
            data-testid="exercise-title"
          >
            <button
              type="button"
              aria-label={`${name}: Übungsdetails ansehen`}
              className="text-left uppercase"
              onClick={() => setPeekOpen(true)}
            >
              {name}
            </button>
          </h2>
          <button
            type="button"
            aria-label="Übungsmenü"
            className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-accent"
            onClick={() => setMenuOpen(true)}
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
        </div>
        <button
          type="button"
          aria-label="Memos bearbeiten"
          className="-mb-1 block w-full truncate py-2 text-left text-sm font-medium italic text-muted-foreground"
          onClick={() => setNotesOpen(true)}
        >
          {memo ? `Memo: ${memo}` : se.note ? `Session-Memo: ${se.note}` : 'Memo hinzufügen'}
        </button>
        {group && (
          <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
            {group.label}
          </p>
        )}
        <p
          className="mt-1 mb-2 truncate text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground"
          data-testid="prev-source"
        >
          {prevLabel}
        </p>
        {proposal && (
          <button
            type="button"
            data-testid="suggestion"
            aria-label={`Vorschlag ${proposal.reps} mal ${formatWeight(proposal.weight)} Kilogramm. ${proposal.reason}. Tippen für die Werte vom letzten Mal`}
            className="mb-2 flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-primary px-3 text-left"
            onClick={() => {
              const last = prevSets[0]
              if (last) {
                setWeight(last.weight_kg)
                setReps(last.reps)
              }
              setWarmupTarget(null)
              setDeclined(true)
              setTouched(true)
            }}
          >
            <TrendingUp className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
                Vorschlag: {formatWeight(proposal.weight)} kg × {proposal.reps}
              </span>
              <span className="block truncate text-sm text-muted-foreground">{proposal.reason}</span>
            </span>
          </button>
        )}
        {warmupPlan.length > 0 && !warmupHidden && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="warmup-plan">
            <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Aufwärmen
            </span>
            {warmupPlan.map((w, i) => {
              const done = i < warmupsDone
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={`Aufwärmsatz ${w.reps} × ${formatWeight(w.weight_kg)} kg${done ? ', erledigt' : ''}`}
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm font-semibold tabular-nums ${
                    done
                      ? 'border-transparent bg-secondary text-muted-foreground line-through'
                      : i === warmupsDone
                        ? 'border-primary text-primary'
                        : 'border-border'
                  }`}
                  onClick={() => {
                    setWeight(w.weight_kg)
                    setReps(w.reps)
                    setWarmup(true)
                  }}
                >
                  {done && <Check className="h-3.5 w-3.5" aria-hidden />}
                  {w.reps} × {formatWeight(w.weight_kg)}
                </button>
              )
            })}
            <button
              type="button"
              className="ml-auto text-xs font-semibold text-muted-foreground"
              onClick={() => {
                // Zurück zum Arbeitssatz, ohne die Vorbelegung neu auszulösen
                setWarmupHidden(true)
                setWeight(warmupTarget ?? prefill.weight)
                setReps(prefill.reps)
                setWarmup(false)
              }}
            >
              Ausblenden
            </button>
          </div>
        )}
        {canWarmup &&
          warmupTarget == null &&
          !warmup &&
          warmupSets(weight, bar, weightStep).length > 0 && (
            <button
              type="button"
              className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-primary"
              onClick={() => setWarmupTarget(weight)}
            >
              <Flame className="h-4 w-4" aria-hidden /> Aufwärmen für {formatWeight(weight)} kg
              vorschlagen
            </button>
          )}
        <SetTable
          sets={se.sets}
          prevSets={prevSets}
          active={active}
          loadType={loadType}
          recordsBySet={recordsBySet}
          compact={!finished}
          onSelect={setEditing}
        />
      </section>

      {!finished && (
        <InputDock
          weight={weight}
          reps={reps}
          kind={kind}
          rpe={rpe}
          weightStep={weightStep}
          loadType={loadType}
          onWeight={(v) => {
            setWeight(v)
            setTouched(true)
          }}
          onReps={(v) => {
            setReps(v)
            setTouched(true)
          }}
          onKind={(k) => {
            setWarmup(k === 'warmup')
            setSetType(k === 'drop' || k === 'backoff' ? k : 'normal')
          }}
          onRpe={setRpe}
          plates={
            bar != null && plates.length > 0
              ? {
                  summary: plateSummary(bar, plateLoad(weight, bar, plates)),
                  onOpen: () => setPlatesOpen(true),
                }
              : undefined
          }
          onSubmit={() =>
            void log({
              reps,
              weight_kg: loadType === 'time' ? 0 : weight,
              ...kindFields(kind),
              rpe: loadType === 'time' || warmup ? null : rpe,
            })
          }
        />
      )}

      <Sheet open={notesOpen} onOpenChange={setNotesOpen} title={`Memos · ${name}`}>
        <div className="space-y-3 pb-2">
          <PermanentNote exerciseId={se.exercise_id} />
          <Textarea
            aria-label="Session-Memo"
            placeholder="Memo für diese Session"
            rows={2}
            defaultValue={se.note}
            onBlur={(e) => {
              if (e.target.value !== se.note) {
                updateSe.mutate(
                  { seId: se.id, data: { note: e.target.value } },
                  { onSuccess: refresh, onError: showError },
                )
              }
            }}
          />
          <SessionNote session={session} />
        </div>
      </Sheet>

      {loadType === 'weight' && (
        <PlateSheet
          open={platesOpen}
          onOpenChange={setPlatesOpen}
          exerciseId={se.exercise_id}
          name={name}
          weight={weight}
          plates={plates}
          setting={setting}
        />
      )}

      <ExercisePeekSheet
        open={peekOpen}
        onOpenChange={setPeekOpen}
        exerciseId={se.exercise_id}
        name={name}
        loadType={loadType}
      />

      <Sheet open={menuOpen} onOpenChange={setMenuOpen} title={name}>
        <div className="flex flex-col gap-2 pb-2">
          <Button
            variant="outline"
            onClick={() => {
              setMenuOpen(false)
              setPeekOpen(true)
            }}
          >
            Übungsdetails
          </Button>
          {loadType === 'weight' && (
            <Button
              variant="outline"
              onClick={() => {
                setMenuOpen(false)
                setPlatesOpen(true)
              }}
            >
              Scheibenrechner &amp; Stange
            </Button>
          )}
          {!finished && (
            <Button
              variant="outline"
              onClick={() => {
                setMenuOpen(false)
                onAddExercise()
              }}
            >
              <Plus className="h-4 w-4" /> Übung hinzufügen
            </Button>
          )}
          {!finished && (
            <Button
              variant="outline"
              onClick={() => {
                setMenuOpen(false)
                onEditExercises()
              }}
            >
              Übungen bearbeiten
            </Button>
          )}
          <Button
            variant="destructive"
            aria-label="Übung entfernen"
            onClick={() => {
              if (confirm('Übung mit allen Sätzen aus dieser Session entfernen?')) {
                setMenuOpen(false)
                deleteSe.mutate({ seId: se.id }, { onSuccess: refresh, onError: showError })
              }
            }}
          >
            Übung entfernen
          </Button>
        </div>
      </Sheet>

      <Sheet open={editing != null} onOpenChange={(o) => !o && setEditing(null)} title="Satz bearbeiten">
        {editing && (
          <div className="space-y-4 pb-2">
            <SetEntry
              initialReps={editing.reps}
              initialWeight={editing.weight_kg}
              initialKind={kindOf(editing)}
              initialRpe={editing.rpe}
              weightStep={weightStep}
              loadType={loadType}
              submitLabel="Speichern"
              disabled={updateSet.isPending || deleteSet.isPending}
              // Sheet erst nach Erfolg schließen: schlägt das Speichern fehl, bleibt die Eingabe stehen
              onSubmit={(v) =>
                updateSet.mutate(
                  { setId: editing.id, data: v },
                  {
                    onSuccess: () => {
                      setEditing(null)
                      return refresh()
                    },
                    onError: showError,
                  },
                )
              }
            />
            <Button
              variant="destructive"
              className="w-full"
              aria-label="Satz löschen"
              disabled={updateSet.isPending || deleteSet.isPending}
              onClick={() => {
                const { reps, weight_kg, is_warmup, set_type, rpe } = editing
                deleteSet.mutate(
                  { setId: editing.id },
                  {
                    onSuccess: () => {
                      setEditing(null)
                      // shortcut: Rückgängig legt den Satz neu an, er landet am Ende der Übung;
                      // für die ursprüngliche Position bräuchte es ein Wiederherstellen im Backend
                      toast('Satz gelöscht', {
                        action: {
                          label: 'Rückgängig',
                          // mutateAsync: läuft auch, wenn die Übung inzwischen gewechselt wurde
                          onClick: () =>
                            void addSet
                              .mutateAsync({
                                seId: se.id,
                                data: { reps, weight_kg, is_warmup, set_type, rpe },
                              })
                              .catch(showError)
                              .finally(refresh),
                        },
                      })
                      return refresh()
                    },
                    onError: showError,
                  },
                )
              }}
            >
              Satz löschen
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  )
}

export function WorkoutPage() {
  const { sessionId } = useParams({ strict: false }) as { sessionId: string }
  const id = Number(sessionId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: session, isLoading, error, refetch } = useGetSessionDetail(id)
  const exercises = useListExercises({ limit: 1000, include_inactive: true })
  // Vergleichswerte und Ziele kommen vom Plantag der Session, nicht vom heutigen Wochentag
  const previous = useGetSessionPrevious(id)
  const addExercise = useAddSessionExercise()
  const finish = useFinishSession()
  const remove = useDeleteSession()
  const order = useOrderSessionExercises()
  const removeExercise = useDeleteSessionExercise()
  const applyToPlan = useApplySessionToPlan()
  const endSession = useActiveSession((s) => s.endSession)
  const defaultRest = useSettings((s) => s.defaultRestSec)
  const activeSessionId = useActiveSession((s) => s.sessionId)
  const appConfig = useGetAppConfig({ query: { staleTime: 60_000 } })
  const [picker, setPicker] = useState(false)
  const [focusIndex, setFocusIndex] = useState(0)
  const [recordsBySet, setRecordsBySet] = useState<Record<number, number[]>>({})
  const [moment, setMoment] = useState<RecordMomentData | null>(null)
  const [editing, setEditing] = useState(false)
  const [askPlan, setAskPlan] = useState(false)
  const [askFinish, setAskFinish] = useState(false)

  if (isLoading) return <Spinner />
  // Vorhandene Daten bleiben stehen, auch wenn ein späteres Nachladen scheitert
  if (!session) {
    return (
      <>
        <PageHeader title="Workout" back="/" />
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title="Session nicht gefunden" />
        ) : (
          // ohne Fehler und ohne Daten: Abfrage pausiert, weil das Gerät offline ist
          <ErrorState
            message={error ? errorMessage(error) : OFFLINE_MESSAGE}
            onRetry={() => void refetch()}
          />
        )}
      </>
    )
  }

  const byId = new Map((exercises.data ?? []).map((e) => [e.id, e]))
  const planned = new Map(
    (previous.data?.exercises ?? []).map((e) => [e.exercise_id, e] as const),
  )
  const finished = session.finished_at != null
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: getGetSessionDetailQueryKey(id),
    })

  const count = session.exercises.length
  const index = Math.min(focusIndex, Math.max(0, count - 1))
  const se = session.exercises[index]
  const plan = se ? planned.get(se.exercise_id) : undefined
  const next = session.exercises[index + 1]
  const go = (delta: 1 | -1) =>
    setFocusIndex(Math.min(Math.max(0, index + delta), Math.max(0, count - 1)))

  // Supersätze: Läufe gleicher group_no; nach der letzten Übung geht es zur ersten offenen der Runde
  const runs = groupRuns(session.exercises)
  const run = runs[index]
  const groupStart = run ? index - run.pos + 1 : 0
  const members = run ? session.exercises.slice(groupStart, groupStart + run.size) : []
  const memberDone = (e: SessionExerciseRead, extra: number) => {
    const target = planned.get(e.exercise_id)?.target_sets
    return target != null && exerciseProgress(e.sets, target).done + extra >= target
  }
  const group =
    run && !finished
      ? {
          label: `Supersatz ${run.letter}${run.pos} von ${run.size}`,
          midRound: run.pos < run.size,
          restSec: Math.max(
            ...members.map((e) => planned.get(e.exercise_id)?.target_rest_sec ?? defaultRest),
          ),
          advance: () => {
            if (run.pos < run.size) return go(1)
            const open = members.findIndex((e, k) => !memberDone(e, k === run.pos - 1 ? 1 : 0))
            setFocusIndex(open >= 0 ? groupStart + open : Math.min(groupStart + run.size, count - 1))
          },
        }
      : null

  const isEditing = editing && count > 0 && !finished

  const onReorder = (ids: number[]) => {
    queryClient.setQueryData<SessionRead>(
      getGetSessionDetailQueryKey(id),
      (old) =>
        old && { ...old, exercises: ids.flatMap((i) => old.exercises.find((x) => x.id === i) ?? []) },
    )
    // Fokus bleibt bei derselben Übung, auch wenn sich ihr Index ändert
    if (se) setFocusIndex(ids.indexOf(se.id))
    order.mutate(
      { sessionId: id, data: { ids } },
      { onSettled: refresh, onError: (e) => toast.error(errorMessage(e)) },
    )
  }

  const onRemove = (seId: number) => {
    const at = session.exercises.findIndex((x) => x.id === seId)
    const sets = session.exercises[at]?.sets.length ?? 0
    if (sets > 0 && !confirm(`${sets} erfasste Sätze werden mit entfernt. Übung entfernen?`)) return
    removeExercise.mutate(
      { seId },
      {
        onSuccess: () => {
          if (at < index) setFocusIndex(index - 1)
          return refresh()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  const finishNow = (message: string) =>
    finish.mutate(
      { sessionId: id },
      {
        onSuccess: async () => {
          endSession()
          useActiveSession.getState().clearRest()
          await queryClient.invalidateQueries()
          toast.success(message)
          // replace: „Fertig“ im Resümee führt zurück zur Seite vor dem Workout
          void navigate({
            to: '/workout/$sessionId/recap',
            params: { sessionId: String(id) },
            replace: true,
          })
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  // Weicht die Session vom Plantag ab, vor dem Beenden anbieten, den Plan anzupassen
  const planDiffers =
    previous.data?.plan_day_name != null &&
    previous.data.planned_exercise_ids.join() !== session.exercises.map((x) => x.exercise_id).join()
  // Beenden nie mit einem einzigen Tipp: danach lassen sich keine Sätze mehr erfassen
  const onFinish = () => (planDiffers ? setAskPlan(true) : setAskFinish(true))
  const setCount = session.exercises.reduce((n, x) => n + x.sets.length, 0)
  const onUpdatePlanAndFinish = () =>
    applyToPlan.mutate(
      { sessionId: id },
      {
        onSuccess: () => {
          setAskPlan(false)
          finishNow('Training beendet · Plan aktualisiert')
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  return (
    <>
      {appConfig.data?.kliment_mode && !finished && activeSessionId === id && <KlimentOverlay intensity={appConfig.data.kliment_intensity} />}
      {moment && <RecordMoment data={moment} onClose={() => setMoment(null)} />}
      {/* Kopf + Übungs-Leiste bleiben beim Scrollen sichtbar */}
      <div className="sticky top-0 z-10 bg-background/95 pb-2 backdrop-blur">
        {finished ? (
          <PageHeader title="Session" back="/history" />
        ) : isEditing ? (
          <header className="safe-top flex items-center justify-between gap-3 px-5 pt-4">
            <h1 className="font-sans text-xs font-bold uppercase tracking-[0.14em] text-primary">
              Übungen bearbeiten
            </h1>
            <Button
              type="button"
              className="rounded-xl px-5 text-sm font-bold uppercase tracking-wide"
              onClick={() => setEditing(false)}
            >
              Fertig
            </Button>
          </header>
        ) : (
          <WorkoutHeader
            startedAt={session.started_at}
            pending={finish.isPending}
            onFinish={onFinish}
          />
        )}
        {count > 0 && (
          <ExerciseStrip
            items={session.exercises.map((x, i) => ({
              id: x.id,
              group: runs[i],
              name: byId.get(x.exercise_id)?.name ?? `Übung ${x.exercise_id}`,
              progress: exerciseProgress(x.sets, planned.get(x.exercise_id)?.target_sets),
            }))}
            selected={index}
            onSelect={setFocusIndex}
            onAdd={finished ? undefined : () => setPicker(true)}
            editing={isEditing}
            onEditStart={finished ? undefined : () => setEditing(true)}
            onReorder={onReorder}
            onRemove={onRemove}
          />
        )}
      </div>
      <div className={finished ? 'pb-6' : 'pb-80'}>
        {session.cycle_name && (
          <p className="px-5 pb-2 text-sm font-semibold text-muted-foreground">
            {session.cycle_name}
          </p>
        )}
        {count === 0 && (
          <div className="space-y-3 px-5">
            <EmptyState title="Noch keine Übungen" hint="Füge deine erste Übung hinzu." />
            <Button variant="outline" className="w-full" onClick={() => setPicker(true)}>
              <Plus className="h-4 w-4" /> Übung hinzufügen
            </Button>
          </div>
        )}
        {se && (
          <ExerciseFocus
            key={se.id}
            se={se}
            index={index}
            total={count}
            nextName={next ? (byId.get(next.exercise_id)?.name ?? `Übung ${next.exercise_id}`) : null}
            exercise={byId.get(se.exercise_id)}
            restSec={plan?.target_rest_sec ?? defaultRest}
            prevSets={plan?.sets.filter((x) => !x.is_warmup) ?? []}
            suggestion={plan?.suggestion ?? null}
            group={group}
            prevLabel={
              previous.isPending ? ' ' : compareLabel(plan, previous.data?.plan_day_name)
            }
            recordsBySet={recordsBySet}
            onRecords={(setId, recs) => setRecordsBySet((m) => ({ ...m, [setId]: recs }))}
            onRecordMoment={setMoment}
            onGo={go}
            onAddExercise={() => setPicker(true)}
            onEditExercises={() => setEditing(true)}
            session={session}
          />
        )}
        {finished && (
          <div className="mt-6 space-y-3 px-5">
            <Button asChild className="w-full">
              <Link to="/workout/$sessionId/recap" params={{ sessionId: String(id) }}>
                Resümee ansehen
              </Link>
            </Button>
            <SessionNote session={session} />
            <Button
              variant="destructive"
              className="w-full"
              onClick={() => {
                if (confirm('Session endgültig löschen?')) {
                  remove.mutate(
                    { sessionId: id },
                    {
                      onSuccess: async () => {
                        await queryClient.invalidateQueries()
                        void navigate({ to: '/history' })
                      },
                      onError: (e) => toast.error(errorMessage(e)),
                    },
                  )
                }
              }}
            >
              Session löschen
            </Button>
          </div>
        )}
      </div>
      <Sheet open={askFinish} onOpenChange={setAskFinish} title="Training beenden?">
        <div className="flex flex-col gap-2 pb-2">
          <p className="text-sm text-muted-foreground">
            {setCount === 0
              ? 'Du hast noch keinen Satz erfasst.'
              : `${setCount} ${setCount === 1 ? 'Satz' : 'Sätze'} erfasst.`}{' '}
            Nach dem Beenden kannst du keine weiteren Sätze hinzufügen.
          </p>
          <Button
            disabled={finish.isPending}
            onClick={() => {
              setAskFinish(false)
              finishNow('Training beendet')
            }}
          >
            Training beenden
          </Button>
          <Button variant="outline" onClick={() => setAskFinish(false)}>
            Weiter trainieren
          </Button>
        </div>
      </Sheet>
      <Sheet open={askPlan} onOpenChange={setAskPlan} title="Plan aktualisieren?">
        <div className="flex flex-col gap-2 pb-2">
          <p className="text-sm text-muted-foreground">
            Übungen oder Reihenfolge weichen vom Trainingstag „{previous.data?.plan_day_name}“ ab.
            Soll der Plan an dieses Training angepasst werden?
          </p>
          <Button
            disabled={applyToPlan.isPending || finish.isPending}
            onClick={onUpdatePlanAndFinish}
          >
            Plan aktualisieren &amp; beenden
          </Button>
          <Button
            variant="outline"
            disabled={applyToPlan.isPending || finish.isPending}
            onClick={() => {
              setAskPlan(false)
              finishNow('Training beendet')
            }}
          >
            Nur beenden
          </Button>
        </div>
      </Sheet>
      <ExercisePicker
        open={picker}
        onOpenChange={setPicker}
        onPick={(ex) =>
          addExercise.mutate(
            { sessionId: id, data: { exercise_id: ex.id } },
            {
              onSuccess: async () => {
                await Promise.all([
                  refresh(),
                  queryClient.invalidateQueries({ queryKey: getGetSessionPreviousQueryKey(id) }),
                ])
                // Neue Übung ans Ende der Session springen lassen
                setFocusIndex(count)
              },
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      />
    </>
  )
}
