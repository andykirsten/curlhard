// Regie und HUD des Trainings-Resümees: Schritte, Bedienung und KPI-Karten über der 3D-Szene.
import { Trophy } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import type { RecapMuscle, RecapPr, SessionRecap } from '@/api'
import { Button } from '@/components/ui/button'
import { formatDate, minutesLabel } from '@/lib/dates'
import { formatInt, kg, prLabel, signedPct } from '@/lib/exerciseStats'
import { buildSteps, topPrs } from '@/lib/recap/steps'
import { usePrefersReducedMotion } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { formatWeight } from '@/lib/weight'
import type { BodySceneProps } from './BodyScene'

// Eigener Chunk (three). Lädt er nicht (offline, neues Deployment), bleibt das HUD allein bedienbar.
const BodyScene = lazy((): Promise<{ default: (props: BodySceneProps) => ReactNode }> =>
  import('./BodyScene').catch(() => ({ default: () => null })),
)

/** Die Szene fliegt 1,1 s; Muskel und Gold-Blitz zünden nach etwa 0,9 s. Darauf sind die Einflüge abgestimmt. */
const IGNITE_MS = 900
const COUNT_MS = 600
/** Mehr Rekordzeilen passen nicht unter den Muskel; der Rest wird gezählt. */
const PR_LINES = 2

const LABEL = 'text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground'

const delayed = (ms: number) => ({ animationDelay: `${ms}ms` })

/** Zählt in ca. 600 ms hoch; Screenreader bekommen nur den Endwert. */
function CountUp({
  value,
  delay,
  format = formatInt,
}: {
  value: number
  delay: number
  format?: (v: number) => string
}) {
  const reduced = usePrefersReducedMotion()
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (reduced) return
    // Zwischenwerte mit so vielen Nachkommastellen wie der Endwert, sonst flackern sie
    const factor = Number.isInteger(value) ? 1 : Number.isInteger(value * 10) ? 10 : 100
    let raf = 0
    let start: number | undefined
    const tick = (now: number) => {
      start ??= now + delay
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      setShown(t === 1 ? value : Math.round(value * (1 - (1 - t) ** 3) * factor) / factor)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, delay, reduced])
  return (
    <>
      <span aria-hidden="true">{format(reduced ? value : shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}

function Unit({ children }: { children: ReactNode }) {
  return <span className="text-[0.6em] text-muted-foreground"> {children}</span>
}

function Stat({
  label,
  delay,
  hint,
  valueClass,
  children,
}: {
  label: string
  delay: number
  hint?: ReactNode
  valueClass: string
  children: ReactNode
}) {
  return (
    // Der Hinweis steht neben dem Label: das hält die Karte flach genug für den Muskel darüber
    <div
      className="recap-slam grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-baseline gap-x-1.5"
      style={delayed(delay)}
    >
      <dt className={LABEL}>{label}</dt>
      <dd
        className={cn(
          'col-span-2 whitespace-nowrap font-display leading-tight tabular-nums',
          valueClass,
        )}
      >
        {children}
      </dd>
      {hint != null && (
        <dd className="col-start-2 row-start-1 truncate text-right text-sm font-semibold leading-tight">
          {hint}
        </dd>
      )}
    </div>
  )
}

function Delta({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="text-muted-foreground">Erstes Mal</span>
  if (pct === 0) return <span className="text-muted-foreground">±0 %</span>
  return (
    <span className={pct > 0 ? 'text-emerald-400' : 'text-muted-foreground'}>
      <span aria-hidden="true">{pct > 0 ? '▲' : '▼'} </span>
      {signedPct(pct)}
    </span>
  )
}

function Intro({ recap }: { recap: SessionRecap }) {
  const value = 'text-[44px] [@media(max-height:700px)]:text-3xl'
  return (
    <div className="px-5 pb-2 [text-shadow:0_2px_18px_#0D0C0B,0_0_6px_#0D0C0B]">
      <h1 className="text-[clamp(2.5rem,13vw,3.75rem)] leading-[1.02] md:text-5xl [@media(max-height:700px)]:text-4xl">
        <span className="recap-slam block">
          {recap.finished_at ? 'Training' : 'Training läuft'}{' '}
        </span>
        <span className="recap-slam block text-primary" style={delayed(120)}>
          {recap.finished_at ? 'abgeschlossen' : 'Zwischenstand'}
        </span>
      </h1>
      <p className="recap-slam mt-1 text-lg font-semibold" style={delayed(240)}>
        {recap.title && <>{recap.title} · </>}
        <span className="text-muted-foreground">
          {formatDate(recap.started_at, 'EEEE, d. MMMM yyyy')}
        </span>
      </p>
      {recap.total_sets === 0 ? (
        <p className="recap-slam mt-6 text-xl font-bold" style={delayed(360)}>
          Keine Arbeitssätze erfasst
        </p>
      ) : (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 [@media(max-height:700px)]:mt-2 [@media(max-height:700px)]:gap-y-1">
          <Stat label="Dauer" delay={400} valueClass={value}>
            {recap.duration_sec == null ? (
              '–'
            ) : (
              <CountUp
                value={Math.round(recap.duration_sec / 60)}
                delay={400}
                format={minutesLabel}
              />
            )}
          </Stat>
          <Stat label="Volumen" delay={520} valueClass={value}>
            {recap.total_volume_kg > 0 ? (
              <>
                <CountUp value={recap.total_volume_kg} delay={520} />
                <Unit>kg</Unit>
              </>
            ) : (
              '–'
            )}
          </Stat>
          <Stat label="Sätze" delay={640} valueClass={value}>
            <CountUp value={recap.total_sets} delay={640} />
          </Stat>
          <Stat
            label="Rekorde"
            delay={760}
            valueClass={cn(value, recap.pr_count > 0 && 'text-gold')}
          >
            <CountUp value={recap.pr_count} delay={760} />
          </Stat>
        </dl>
      )}
    </div>
  )
}

const prValue = (pr: RecapPr) => (pr.kind === 'reps' ? `${pr.value} Wdh.` : kg(pr.value))

function MuscleCard({ muscle }: { muscle: RecapMuscle }) {
  const { top_set: top, best_e1rm: e1rm, volume_delta_pct: volumeDelta } = muscle
  const record = muscle.prs.length > 0
  const lines = topPrs(muscle.prs).slice(0, PR_LINES)
  // Wie `pr_count` zählt auch hier jedes Rekord-Ereignis
  const more = muscle.prs.length - lines.length
  const value = 'text-[32px] [@media(max-height:700px)]:text-2xl'
  // Bei nur einer Übung steht ihr Name schon unter dem Muskel
  const several = muscle.exercises.length > 1
  const at = IGNITE_MS
  return (
    <div
      className={cn(
        'recap-slam rounded-3xl border bg-card/85 backdrop-blur',
        record && 'border-2 border-gold shadow-[0_0_32px_hsl(var(--gold)/0.35)]',
      )}
      style={delayed(at - 120)}
    >
      {record && (
        <p
          className="recap-stamp relative flex items-center justify-center gap-2 overflow-hidden rounded-t-[22px] bg-gold py-1.5 font-display text-[28px] uppercase leading-tight tracking-wide text-background [@media(max-height:700px)]:py-0.5 [@media(max-height:700px)]:text-xl"
          style={{
            ...delayed(at),
            backgroundImage:
              'repeating-linear-gradient(135deg, rgba(0,0,0,0.1) 0 16px, transparent 16px 32px)',
          }}
        >
          <Trophy className="h-6 w-6" aria-hidden="true" />
          Neuer Rekord
          <span
            aria-hidden="true"
            className="recap-shine absolute inset-y-0 left-0 w-1/3"
            style={delayed(at + 450)}
          />
        </p>
      )}
      <div className="px-4 py-3 [@media(max-height:700px)]:px-3 [@media(max-height:700px)]:py-2">
        <div className="recap-slam" style={delayed(at - 60)}>
          <h2 className="break-words text-[42px] leading-[1.08] text-primary [@media(max-height:700px)]:text-3xl">
            {muscle.name}
          </h2>
          <p className="line-clamp-2 text-sm font-semibold text-muted-foreground [@media(max-height:700px)]:line-clamp-1">
            {muscle.exercises.join(' · ')}
          </p>
        </div>
        {/* Halteübungen haben weder Volumen noch Top-Satz: dann bleibt die Kachel weg statt „0 kg“ */}
        <dl className="mt-2 grid grid-cols-2 gap-x-5 gap-y-2 [@media(max-height:700px)]:mt-1 [@media(max-height:700px)]:gap-y-0.5">
          <Stat label="Sätze" delay={at} valueClass={value}>
            <CountUp value={muscle.sets} delay={at} format={formatWeight} />
          </Stat>
          {muscle.volume_kg > 0 && (
            <Stat
              label="Volumen"
              delay={at + 80}
              valueClass={value}
              hint={<Delta pct={volumeDelta} />}
            >
              <CountUp value={muscle.volume_kg} delay={at + 80} />
              <Unit>kg</Unit>
            </Stat>
          )}
          {top && (
            <Stat
              label="Top-Satz"
              delay={at + 160}
              valueClass={value}
              hint={
                several && <span className="text-muted-foreground">{muscle.top_set_exercise}</span>
              }
            >
              {/* Körpergewichtsübung ohne Last: nur die Wiederholungen */}
              {top.weight_kg > 0 ? (
                <>
                  <CountUp value={top.weight_kg} delay={at + 160} format={formatWeight} />
                  <Unit>kg</Unit> × {top.reps}
                </>
              ) : (
                <>
                  <CountUp value={top.reps} delay={at + 160} />
                  <Unit>Wdh.</Unit>
                </>
              )}
            </Stat>
          )}
          {e1rm != null && e1rm > 0 && (
            <Stat
              label="e1RM"
              delay={at + 240}
              valueClass={value}
              hint={
                // „Erstes Mal“ nur, wenn es wirklich keinen Vergleich gibt
                muscle.e1rm_delta_pct != null || volumeDelta == null ? (
                  <Delta pct={muscle.e1rm_delta_pct} />
                ) : undefined
              }
            >
              <CountUp value={e1rm} delay={at + 240} format={formatWeight} />
              <Unit>kg</Unit>
            </Stat>
          )}
        </dl>
        {record && (
          <ul className="mt-2 border-t border-gold/40 pt-1 [@media(max-height:700px)]:mt-1">
            {lines.map((pr, i) => (
              <li
                key={`${pr.exercise_name}-${pr.kind}-${pr.reps}`}
                className="recap-slam flex items-baseline justify-between gap-3"
                style={delayed(at + 320 + i * 100)}
              >
                <span className="min-w-0 truncate text-sm font-bold">
                  {prLabel(pr.kind, pr.reps)}
                  {several && (
                    <span className="font-semibold text-muted-foreground">
                      {' '}
                      · {pr.exercise_name}
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap font-display text-2xl tabular-nums text-gold [@media(max-height:700px)]:text-lg">
                  {prValue(pr)}
                </span>
              </li>
            ))}
            {more > 0 && (
              <li
                className="recap-slam text-xs font-semibold text-muted-foreground"
                style={delayed(at + 320 + lines.length * 100)}
              >
                + {more} {more === 1 ? 'weiterer Rekord' : 'weitere Rekorde'}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}

function Finale({ recap }: { recap: SessionRecap }) {
  // Nur Halteübungen: „0 kg bewegt“ wäre kein Erfolg, dann zählen die Sätze
  const moved = recap.total_volume_kg > 0
  return (
    <div className="px-5 pb-2 text-center">
      <h2 className="recap-slam text-3xl text-primary" style={delayed(300)}>
        Starke Leistung
      </h2>
      <p
        className="recap-stamp font-display text-[clamp(3.5rem,20vw,5.5rem)] leading-[1.1] tabular-nums"
        style={delayed(500)}
      >
        <CountUp value={moved ? recap.total_volume_kg : recap.total_sets} delay={600} />
        {moved && <Unit>kg</Unit>}
      </p>
      <p className={cn('recap-slam', LABEL)} style={delayed(650)}>
        {moved ? 'Gesamtvolumen' : recap.total_sets === 1 ? 'Satz' : 'Sätze'}
      </p>
      <p
        className={cn(
          'recap-slam mt-3 flex items-center justify-center gap-3 font-display text-4xl uppercase',
          recap.pr_count > 0 ? 'text-gold' : 'text-muted-foreground',
        )}
        style={delayed(900)}
      >
        <Trophy className="h-8 w-8" aria-hidden="true" />
        <span>
          <CountUp value={recap.pr_count} delay={900} />{' '}
          {recap.pr_count === 1 ? 'Rekord' : 'Rekorde'}
        </span>
      </p>
    </div>
  )
}

export function RecapHud({ recap, onClose }: { recap: SessionRecap; onClose: () => void }) {
  const steps = buildSteps(recap)
  const last = steps.length - 1
  const [rawIndex, setIndex] = useState(0)
  // Frisch geladene Daten können weniger Schritte haben
  const index = Math.min(rawIndex, last)
  const step = steps[index]!
  const reduced = usePrefersReducedMotion()
  const muscle = step.kind === 'muscle' ? step.muscle : null
  const record = muscle != null && muscle.prs.length > 0
  const next = () => setIndex((i) => Math.min(i + 1, last))
  const back = () => setIndex((i) => Math.max(Math.min(i, last) - 1, 0))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') back()
      // Auf einem Button löst die Leertaste schon dessen Klick aus: nicht doppelt blättern
      else if (e.key === ' ' && !(e.target as Element).closest?.('button, a')) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    if (!record) return
    const timer = window.setTimeout(() => navigator.vibrate?.(60), reduced ? 0 : IGNITE_MS)
    return () => window.clearTimeout(timer)
  }, [index, record, reduced])

  return (
    // `dark`: die Bühne ist auch im Light-Theme dunkel
    <div className="dark fixed inset-0 z-50 overflow-hidden bg-[#0D0C0B] text-foreground">
      <Suspense fallback={null}>
        <BodyScene
          phase={step.kind === 'muscle' ? 'tour' : step.kind}
          active={muscle?.name ?? null}
          flash={record ? 'pr' : 'none'}
          intensities={Object.fromEntries(recap.muscles.map((m) => [m.name, m.intensity]))}
          reducedMotion={reduced}
        />
      </Suspense>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-[#0D0C0B] via-[#0D0C0B]/80 to-transparent" />
      {/* Tippen auf die Szene blättert weiter; Tastatur und Screenreader nutzen den Button */}
      <div
        data-testid="recap-tap"
        aria-hidden="true"
        className="absolute inset-0 cursor-pointer"
        onClick={next}
      />
      {record && (
        <div
          key={index}
          aria-hidden="true"
          className="recap-flash pointer-events-none absolute inset-0"
        />
      )}
      <div className="safe-top safe-bottom pointer-events-none relative flex h-full flex-col">
        <header className="px-4 pt-3">
          {last > 0 && (
            <div
              role="progressbar"
              aria-label="Fortschritt"
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={index + 1}
              className="flex gap-1"
            >
              {steps.map((_, i) => (
                <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
                  <span
                    className={cn(
                      'block h-full bg-primary motion-safe:transition-[width] motion-safe:duration-500',
                      i <= index ? 'w-full' : 'w-0',
                    )}
                  />
                </span>
              ))}
            </div>
          )}
          <div className="flex h-12 items-center justify-end">
            {index < last && (
              <Button
                variant="ghost"
                className="pointer-events-auto -mr-2 font-bold uppercase tracking-wide text-muted-foreground"
                onClick={() => setIndex(last)}
              >
                Überspringen
              </Button>
            )}
          </div>
        </header>
        <div className="flex-1" />
        {/* Ab Tablet bzw. quer steht die Karte links neben dem Körper */}
        <div
          aria-live="polite"
          className="flex min-h-0 w-full max-w-md flex-col md:max-w-sm md:pl-4"
        >
          <div
            key={index}
            className={cn(
              'pointer-events-auto min-h-0 overflow-y-auto overflow-x-hidden',
              // Die Karte lässt dem Muskel Platz und scrollt notfalls
              muscle && 'mx-3 max-h-[56vh] rounded-3xl md:max-h-full',
            )}
          >
            {step.kind === 'intro' && <Intro recap={recap} />}
            {muscle && <MuscleCard muscle={muscle} />}
            {step.kind === 'finale' && <Finale recap={recap} />}
          </div>
        </div>
        <footer className="pointer-events-auto mx-auto flex w-full max-w-md gap-3 p-4 [@media(max-height:700px)]:py-2 md:mx-0 md:max-w-sm">
          {step.kind === 'finale' && (
            <Button
              variant="outline"
              size="lg"
              className="h-14 flex-1 rounded-2xl font-bold uppercase [@media(max-height:700px)]:h-12"
              onClick={() => setIndex(0)}
            >
              Nochmal
            </Button>
          )}
          {/* Bleibt dasselbe Element, damit der Tastaturfokus beim Blättern erhalten bleibt */}
          <Button
            size="lg"
            className="h-14 flex-[2] rounded-2xl font-display text-xl font-normal uppercase tracking-wider [@media(max-height:700px)]:h-12"
            onClick={(e) => {
              if (index < last) next()
              // Der zweite Tipp eines Doppeltipps auf „Weiter“ soll nicht gleich schließen
              else if (e.detail < 2) onClose()
            }}
          >
            {index < last ? 'Weiter' : 'Fertig'}
          </Button>
        </footer>
      </div>
    </div>
  )
}
