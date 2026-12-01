import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
}

/**
 * Höhe der Bildschirmtastatur: iOS verkleinert bei offener Tastatur nur den Visual Viewport,
 * am unteren Rand fixierte Elemente lägen sonst dahinter.
 */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () =>
      setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return inset
}

// Eigene Komponente: nur gemountet, solange das Sheet offen ist (Viewport-Listener)
function SheetContent({ title, children }: Pick<SheetProps, 'title' | 'children'>) {
  const keyboard = useKeyboardInset()
  return (
    <Dialog.Content
      aria-describedby={undefined}
      style={{ '--kb': `${keyboard}px` } as CSSProperties}
      className="safe-bottom fixed inset-x-0 bottom-[var(--kb)] z-50 mx-auto flex max-h-[calc(85vh-var(--kb))] w-full max-w-xl flex-col rounded-t-2xl border bg-background p-4 shadow-lg [--safe-min-b:1rem] md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85vh] md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl"
    >
      <div className="mb-3 flex items-center justify-between">
        <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
        <Dialog.Close
          aria-label="Schließen"
          className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-accent"
        >
          <X className="h-5 w-5" />
        </Dialog.Close>
      </div>
      <div className="overflow-y-auto">{children}</div>
    </Dialog.Content>
  )
}

/** Bottom Sheet (Radix Dialog). */
export function Sheet({ open, onOpenChange, title, children }: SheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <SheetContent title={title}>{children}</SheetContent>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
