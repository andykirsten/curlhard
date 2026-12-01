import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { beep } from '@/lib/sound'
import { formatClock, isFinished, remainingSeconds } from '@/lib/timer'
import { useActiveSession } from '@/stores/activeSession'

const FINISHED_VISIBLE_MS = 8000

/**
 * Pausen-Timer: rechnet mit gespeichertem Endzeitpunkt statt Zählern.
 * Nach Bildschirmsperre/Tab-Wechsel wird beim Zurückkehren neu berechnet.
 * Kompakte Leiste im Eingabe-Dock, damit „Satz abhaken“ während der Pause erreichbar bleibt.
 */
export function RestTimer({ now = () => Date.now() }: { now?: () => number }) {
  const endsAt = useActiveSession((s) => s.restEndsAt)
  const total = useActiveSession((s) => s.restTotalSec)
  const clear = useActiveSession((s) => s.clearRest)
  const extend = useActiveSession((s) => s.extendRest)
  const [tick, setTick] = useState(now())
  const notified = useRef<number | null>(null)

  useEffect(() => {
    if (endsAt == null) return
    const update = () => setTick(now())
    update()
    const id = window.setInterval(update, 250)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('focus', update)
    window.addEventListener('pageshow', update)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('focus', update)
      window.removeEventListener('pageshow', update)
    }
  }, [endsAt, now])

  const finished = endsAt != null && isFinished(endsAt, tick)

  useEffect(() => {
    if (finished && endsAt != null && notified.current !== endsAt) {
      notified.current = endsAt
      beep()
      // Android; iOS Safari kennt keine Vibration
      if ('vibrate' in navigator) navigator.vibrate([200, 100, 200])
    }
  }, [finished, endsAt])

  // Bildschirm während der Pause anlassen, sonst bleibt das Pausenende am gesperrten Gerät unbemerkt
  useEffect(() => {
    if (endsAt == null || finished || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const acquire = () => {
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (cancelled) void l.release()
          else lock = l
        })
        .catch(() => undefined)
    }
    acquire()
    // Das System gibt die Sperre beim Verlassen der Seite frei: beim Zurückkehren neu anfordern
    document.addEventListener('visibilitychange', acquire)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release()
    }
  }, [endsAt, finished])

  // „Pause vorbei“ schließt sich nach kurzer Zeit selbst (auch bei einem alten, wiederhergestellten Timer)
  useEffect(() => {
    if (!finished) return
    const id = window.setTimeout(clear, FINISHED_VISIBLE_MS)
    return () => window.clearTimeout(id)
  }, [finished, endsAt, clear])

  if (endsAt == null) return null
  const remaining = remainingSeconds(endsAt, tick)
  const progress = total > 0 ? Math.min(100, ((total - remaining) / total) * 100) : 100

  if (finished) {
    return (
      <div
        role="timer"
        aria-live="assertive"
        className="overflow-hidden rounded-2xl bg-primary text-primary-foreground"
      >
        <button
          type="button"
          aria-label="Timer schließen"
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2 text-left"
          onClick={clear}
        >
          <span>
            <span className="block text-[11px] font-bold uppercase tracking-[0.16em] opacity-80">
              Pause vorbei
            </span>
            <span className="block font-display text-2xl uppercase leading-tight">
              Ab an die Bank!
            </span>
            <span className="sr-only" data-testid="timer-clock">
              {formatClock(remaining)}
            </span>
          </span>
          <X className="h-6 w-6 shrink-0" aria-hidden />
        </button>
      </div>
    )
  }

  return (
    <div
      role="timer"
      aria-live="off"
      className="overflow-hidden rounded-2xl bg-foreground text-background"
    >
      <div className="h-1">
        <div
          className="h-full origin-left bg-primary transition-transform"
          style={{ transform: `scaleX(${progress / 100})` }}
        />
      </div>
      <div className="flex items-center gap-2 py-1.5 pl-4 pr-1.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-bold uppercase tracking-[0.16em] opacity-70">
            Pause · Ziel {formatClock(total)}
          </div>
          <div className="font-display text-3xl leading-none tabular-nums" data-testid="timer-clock">
            {formatClock(remaining)}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="rounded-xl border-2 border-background bg-transparent px-3 font-bold text-background hover:bg-background/10 hover:text-background"
          onClick={() => extend(30)}
        >
          +30 s
        </Button>
        <Button type="button" className="rounded-xl px-3 font-bold" onClick={clear}>
          Weiter
        </Button>
      </div>
    </div>
  )
}
