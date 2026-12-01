import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_PLATES } from '@/lib/plates'

export type Theme = 'light' | 'dark' | 'system'
export type WeightStep = 1.25 | 2.5

interface SettingsState {
  defaultRestSec: number
  weightStep: WeightStep
  theme: Theme
  /** Vorhandene Scheiben (kg) für den Scheibenrechner */
  plates: number[]
  /** Zeitpunkt (ms), an dem der Deload-Hinweis ausgeblendet wurde */
  deloadDismissedAt: number | null
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      defaultRestSec: 90,
      weightStep: 2.5,
      theme: 'system',
      plates: DEFAULT_PLATES,
      deloadDismissedAt: null,
      set: (patch) => set(patch),
    }),
    { name: 'curlhard-settings' },
  ),
)

export function isDark(theme: Theme, prefersDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && prefersDark)
}

// hsl(38 24% 91%), --background des hellen Themes
const THEME_COLOR_LIGHT = '#EEEAE3'

export function applyTheme(theme: Theme): void {
  const prefersDark =
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const dark = isDark(theme, prefersDark)
  document.documentElement.classList.toggle('dark', dark)
  // Statusleiste/Browser-UI in der Hintergrundfarbe des Themes (--background aus index.css)
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#0D0C0B' : THEME_COLOR_LIGHT)
}
