import { expect, it } from 'vitest'
import { errorMessage, OFFLINE_MESSAGE } from './query'

it('zeigt Netzwerkfehler auf Deutsch statt des Browser-Textes', () => {
  expect(errorMessage(new TypeError('Load failed'))).toBe(OFFLINE_MESSAGE)
  expect(errorMessage(new Error('Sonstiges'))).toBe('Sonstiges')
})
