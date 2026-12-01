import { Toaster } from 'sonner'
import { useSettings } from '@/stores/settings'

/** Toasts im gewählten Theme (sonner wäre sonst immer hell). */
export function AppToaster() {
  const theme = useSettings((s) => s.theme)
  return <Toaster position="top-center" richColors theme={theme} />
}
