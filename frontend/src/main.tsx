import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppToaster } from '@/components/AppToaster'
import { unlockSpeech } from '@/lib/kliment'
import { unlockAudio } from '@/lib/sound'
import { queryClient } from '@/lib/query'
import { applyTheme, useSettings } from '@/stores/settings'
import { router } from './router'
import './assets/fonts/fonts.css'
import './index.css'

applyTheme(useSettings.getState().theme)
useSettings.subscribe((s) => applyTheme(s.theme))
// Theme „System“ folgt dem automatischen Hell/Dunkel-Wechsel des Geräts
window
  .matchMedia?.('(prefers-color-scheme: dark)')
  .addEventListener('change', () => applyTheme(useSettings.getState().theme))
// iOS schaltet Web Audio erst nach einer Nutzergeste frei und pausiert es nach einer
// Bildschirmsperre wieder: bei jeder Geste erneut freischalten
window.addEventListener('pointerdown', unlockAudio)
// Sprachausgabe (Kliment-Modus) braucht unter iOS ebenfalls eine Nutzergeste
window.addEventListener('pointerdown', unlockSpeech, { once: true })

// Nach einem Deploy fehlen die Chunks der alten Version: einmal neu laden statt Fehlerseite
window.addEventListener('vite:preloadError', () => {
  const key = 'curlhard-chunk-reload'
  if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 30_000) return
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} context={{ queryClient }} />
      <AppToaster />
    </QueryClientProvider>
  </StrictMode>,
)
