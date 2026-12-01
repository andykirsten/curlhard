import { useCanGoBack, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { useRef } from 'react'
import { useGetSessionRecap } from '@/api'
import { Spinner } from '@/components/Layout'
import { RecapHud } from '@/components/recap/RecapHud'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/query'

export function RecapPage() {
  const { sessionId } = useParams({ strict: false })
  const id = Number(sessionId)
  const router = useRouter()
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  const closed = useRef(false)
  // Immer frisch rechnen: Sätze können seit dem letzten Öffnen geändert worden sein
  const recap = useGetSessionRecap(id, { query: { refetchOnMount: 'always' } })

  const close = () => {
    // Doppeltipp auf „Fertig“ darf nicht zwei Seiten zurückspringen
    if (closed.current) return
    closed.current = true
    if (canGoBack) router.history.back()
    else void navigate({ to: '/' })
  }

  if (recap.data) return <RecapHud key={id} recap={recap.data} onClose={close} />
  return (
    <div className="dark safe-top safe-bottom fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0D0C0B] p-6 text-center text-foreground [--safe-min-b:1.5rem] [--safe-min-t:1.5rem]">
      {recap.isError ? (
        <p role="alert" className="text-lg font-semibold">
          {errorMessage(recap.error)}
        </p>
      ) : recap.isPaused ? (
        <p role="alert" className="text-lg font-semibold">
          Keine Verbindung. Das Resümee lädt, sobald du wieder online bist.
        </p>
      ) : (
        <Spinner label="Resümee wird geladen …" />
      )}
      <Button variant="outline" onClick={close}>
        Zurück
      </Button>
    </div>
  )
}
