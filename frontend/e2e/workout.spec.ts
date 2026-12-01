import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const ADMIN = { email: 'admin@example.com', password: 'e2e-admin-password' }

const USER = { email: 'anna@example.com', password: 'anna-secret-password', name: 'Anna' }

// Alle Playwright-Projekte teilen sich eine Datenbank: jeder Test legt seinen eigenen Nutzer an
function userFor(project: string) {
  return { ...USER, email: `anna-${project}@example.com` }
}

async function createUser(request: APIRequestContext, email: string, password: string) {
  const headers = { Origin: 'http://localhost:5173' }
  await request.post('/api/v1/auth/login', {
    data: { email: ADMIN.email, password: ADMIN.password },
    headers,
  })
  const invite = await (await request.post('/api/v1/admin/invites', { data: {}, headers })).json()
  await request.post('/api/v1/auth/logout', { headers })
  const res = await request.post('/api/v1/auth/register', {
    data: { email, password, display_name: 'Neu', invite_code: invite.code },
    headers,
  })
  expect(res.status()).toBe(201)
  await request.post('/api/v1/auth/logout', { headers })
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('E-Mail').fill(email)
  await page.getByLabel('Passwort').fill(password)
  await page.getByRole('button', { name: 'Anmelden' }).click()
}

test('Einladung → Registrierung → Plan → Workout loggen → Fortschritt', async ({ page }, testInfo) => {
  const USER = userFor(testInfo.project.name)
  // --- Admin erzeugt Einladungscode ---
  await login(page, ADMIN.email, ADMIN.password)
  await expect(page.getByRole('heading', { name: /Heute/ })).toBeVisible()
  await page.goto('/admin')
  await page.getByRole('button', { name: /Einladungscode erzeugen/ }).click()
  const code = (await page.getByTestId('invite-code').textContent())!.trim()
  expect(code.length).toBeGreaterThan(8)

  // --- Abmelden, als neue Nutzerin registrieren ---
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.getByRole('link', { name: /registrieren/ }).click()
  await page.getByLabel('Einladungscode').fill(code)
  await page.getByLabel('Name').fill(USER.name)
  await page.getByLabel('E-Mail').fill(USER.email)
  await page.getByLabel('Passwort').fill(USER.password)
  await page.getByRole('button', { name: 'Registrieren' }).click()
  await expect(page.getByRole('heading', { name: /Heute/ })).toBeVisible()
  await expect(page.getByText('Noch kein aktiver Plan')).toBeVisible()

  // --- Plan mit Trainingstag für heute anlegen ---
  await page.getByRole('link', { name: 'Pläne', exact: true }).click()
  await page.getByLabel('Name des neuen Plans').fill('Push Pull')
  await page.getByRole('button', { name: 'Plan anlegen', exact: true }).click()
  await page.getByRole('link', { name: 'Push Pull' }).click()
  await page.getByLabel('Name des neuen Trainingstags').fill('Push')
  await page.getByRole('button', { name: 'Trainingstag hinzufügen' }).click()
  const today = new Date().toLocaleDateString('de-DE', { weekday: 'long' })
  const chip = page.getByRole('group', { name: 'Wochentage' }).getByRole('button', { name: today })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')

  for (const name of ['Bankdrücken', 'Schulterdrücken']) {
    await page.getByRole('button', { name: 'Übung hinzufügen' }).click()
    await page.getByLabel('Übung suchen').fill(name)
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible()
  }

  // Sätze im Editor per Tastatur ändern: bestehenden Wert löschen und neu tippen
  await page.getByRole('button', { name: 'Schulterdrücken bearbeiten' }).click()
  const sets = page.getByLabel('Sätze', { exact: true })
  await sets.fill('')
  await expect(sets).toHaveValue('')
  await sets.pressSequentially('2')
  await expect(sets).toHaveValue('2')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText(/^2 × /).first()).toBeVisible()

  // --- Heute: Plan-Tag erscheint, Workout starten ---
  await page.getByRole('link', { name: 'Heute', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Push', exact: true })).toBeVisible()
  await expect(page.getByText('Bankdrücken')).toBeVisible()
  await page.getByRole('button', { name: 'Workout starten' }).click()
  await expect(page.getByRole('heading', { name: 'Läuft' })).toBeVisible()
  await expect(page.getByTestId('exercise-title')).toHaveText('Bankdrücken')

  // --- Sätze loggen: Werte im Dock anpassen, abhaken, Pausen-Dock läuft ---
  const doneRows = page.getByTestId('set-row')
  await page.getByRole('button', { name: 'Gewicht (kg) erhöhen' }).click()
  await page.getByRole('button', { name: 'Gewicht (kg) erhöhen' }).click()
  await expect(page.getByTestId('active-row')).toContainText('8 × 25 kg')
  await page.getByRole('button', { name: /Satz abhaken/ }).click()
  await expect(doneRows).toHaveCount(1)
  await expect(doneRows.first()).toContainText('8 × 25 kg')
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByTestId('timer-clock')).toContainText(/\d:\d\d/)

  // Pause beenden, damit das Eingabe-Dock wieder frei ist
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()
  // Werte per Tastatur eingeben
  await page.getByRole('textbox', { name: 'Gewicht (kg)' }).fill('22,5')
  await page.getByRole('textbox', { name: 'Wiederholungen' }).fill('6')
  await expect(page.getByTestId('active-row')).toContainText('6 × 22,5 kg')
  // Optionale Anstrengung: RPE 8 (2 Wdh. in Reserve)
  await page.getByRole('radio', { name: /^RPE 8/ }).click()
  await page.getByRole('button', { name: /Satz abhaken/ }).click()
  await expect(doneRows).toHaveCount(2)
  await expect(doneRows.nth(1)).toContainText('6 × 22,5 kg@8')

  // Pause beenden, damit das Eingabe-Dock wieder frei ist
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()

  // --- Scheibenrechner: Schulterdrücken ist eine Langhantel-Übung → 20-kg-Stange ---
  await page.getByRole('tab', { name: /^Übung 2: Schulterdrücken/ }).click()
  await expect(page.getByTestId('exercise-title')).toHaveText('Schulterdrücken')
  await page.getByRole('textbox', { name: 'Gewicht (kg)' }).fill('60')
  await page.getByRole('button', { name: /Scheibenrechner: Stange 20 · je Seite 20$/ }).click()
  await expect(page.getByTestId('plate-per-side')).toHaveText('Je Seite: 20')
  // Eigenes Stangengewicht für diese Übung, danach zurück auf den Standard
  await page.getByRole('radio', { name: '15', exact: true }).click()
  await expect(page.getByTestId('plate-per-side')).toHaveText('Je Seite: 20 + 2,5')
  await page.getByRole('button', { name: 'Auf Standard (20 kg) zurücksetzen' }).click()
  await expect(page.getByTestId('plate-per-side')).toHaveText('Je Seite: 20')
  await page.getByRole('button', { name: 'Schließen' }).click()

  // --- Aufwärmen: Vorschlag zum Dock-Gewicht, Aufwärmsatz abhaken, zurück zum Arbeitssatz ---
  await page.getByRole('button', { name: 'Aufwärmen für 60 kg vorschlagen' }).click()
  const warmupPlan = page.getByTestId('warmup-plan')
  await expect(warmupPlan).toContainText('10 × 20')
  await expect(warmupPlan).toContainText('2 × 47,5')
  await expect(page.getByTestId('active-row')).toContainText('10 × 20 kg')
  await page.getByRole('button', { name: /Satz abhaken/ }).click()
  await expect(page.getByRole('button', { name: 'Aufwärmsatz 10 × 20 kg, erledigt' })).toBeVisible()
  await expect(page.getByTestId('active-row')).toContainText('5 × 25 kg')
  await page.getByRole('button', { name: 'Ausblenden' }).click()
  await expect(page.getByTestId('active-row')).toContainText('× 60 kg')

  // --- Doppeltipp (prellender Finger) erzeugt nur einen Satz ---
  await page.getByRole('button', { name: /Satz abhaken/ }).dblclick()
  await expect(doneRows).toHaveCount(2)
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()

  // --- Training beenden (mit Rückfrage), im Verlauf auffindbar ---
  await page.getByRole('button', { name: 'Beenden' }).click()
  await expect(page.getByRole('dialog')).toContainText('4 Sätze erfasst')
  await page.getByRole('button', { name: 'Training beenden' }).click()
  // Resümee startet automatisch: Intro → Brust → Schultern → Finale
  await expect(page).toHaveURL(/\/workout\/\d+\/recap$/)
  await expect(page.getByRole('heading', { name: 'Training abgeschlossen' })).toBeVisible()
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Brust' })).toBeVisible()
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Schultern' })).toBeVisible()
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Starke Leistung' })).toBeVisible()
  await page.getByRole('button', { name: 'Fertig', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Heute/ })).toBeVisible()
  await page.getByRole('link', { name: 'Verlauf', exact: true }).click()
  await expect(page.getByText('2 Übungen · 4 Sätze')).toBeVisible()

  // --- Übungsdetail: Kennzahlen aus den geloggten Sätzen ---
  await page.getByRole('link', { name: 'Übungen', exact: true }).click()
  await page.getByLabel('Übungen suchen').fill('Bankdrücken')
  await page.getByRole('link', { name: /^Bankdrücken/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Bankdrücken' })).toBeVisible()
  // e1RM = 40 * (1 + 8/30) = 31,67 kg (Hero, Hochzähl-Animation läuft aus)
  await expect(page.getByText('31,67').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'e1RM-Verlauf' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Insgesamt' })).toBeVisible()

  // --- Tab Historie: Session mit Sätzen, direkt verlinkbar über ?tab= ---
  await page.getByRole('radio', { name: 'Historie' }).click()
  await expect(page).toHaveURL(/tab=historie/)
  await expect(page.getByText('25 kg × 8')).toBeVisible()
  await expect(page.getByText('22,5 kg × 6')).toBeVisible()

  // --- Einstieg aus Heute: Übungszeile ist ein Link, Zurück führt zur Tagesansicht ---
  await page.getByRole('link', { name: 'Heute', exact: true }).click()
  await page.getByRole('link', { name: /Bankdrücken/ }).click()
  await expect(page.getByRole('heading', { name: 'Bankdrücken' })).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).click()
  await expect(page.getByRole('heading', { name: 'Push', exact: true })).toBeVisible()

  // --- Workout (hier die beendete Session): Titel antippen öffnet die Schnellansicht mit Link zur vollen Seite ---
  await page.getByRole('link', { name: 'Zusammenfassung' }).click()
  await expect(page.getByTestId('exercise-title')).toHaveText('Bankdrücken')
  // Resümee erneut öffnen; „Fertig“ führt zurück in die Session
  await page.getByRole('link', { name: 'Resümee ansehen' }).click()
  await expect(page).toHaveURL(/\/recap$/)
  await page.getByRole('button', { name: 'Überspringen' }).click()
  await page.getByRole('button', { name: 'Fertig', exact: true }).click()
  await expect(page).toHaveURL(/\/workout\/\d+$/)
  await page.getByTestId('exercise-title').getByRole('button').click()
  await expect(page.getByRole('dialog').getByText('Nächstes PR-Ziel')).toBeVisible()
  await page.getByRole('link', { name: 'Alle Statistiken' }).click()
  await expect(page).toHaveURL(/\/exercises\/\d+/)
  await expect(page.getByRole('heading', { name: 'Bankdrücken' })).toBeVisible()
})

test('falsche Zugangsdaten zeigen eine Fehlermeldung', async ({ page }) => {
  await login(page, ADMIN.email, 'falsches-passwort-123')
  await expect(page.getByRole('alert')).toContainText('E-Mail oder Passwort falsch')
  await expect(page).toHaveURL(/\/login/)
})

test('geschützte Seiten leiten auf den Login um', async ({ page }) => {
  await page.goto('/plans')
  await expect(page).toHaveURL(/\/login/)
})

test('Beispielplan aus dem Startkatalog anlegen', async ({ page, request }, testInfo) => {
  const email = `beispiel-${testInfo.project.name}@example.com`
  await createUser(request, email, 'beispiel-secret-password')
  await login(page, email, 'beispiel-secret-password')
  await page.getByRole('link', { name: 'Pläne', exact: true }).click()
  await expect(page.getByText('Noch keine Pläne')).toBeVisible()
  await page.getByRole('button', { name: 'Beispielplan anlegen' }).click()
  await expect(page.getByRole('link', { name: /Beispielplan/ })).toBeVisible()
  await expect(page.getByText(/Push \(Mo\)/)).toBeVisible()
})

test('Statistik-Tab: Balance, Rekorde und Körpergewicht eintragen', async ({ page, request }, testInfo) => {
  const email = `statistik-${testInfo.project.name}@example.com`
  await createUser(request, email, 'statistik-secret-password')
  await login(page, email, 'statistik-secret-password')
  await page.getByRole('link', { name: 'Statistik', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Statistik', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Muskelgruppen-Balance' })).toBeVisible()
  await expect(page.getByText('Noch keine Daten – trainiere ein paar Wochen.')).toBeVisible()
  // Gewicht eintragen: erscheint groß in der Karte
  await expect(page.getByTestId('body-weight-current')).toHaveText('–')
  await page.getByRole('button', { name: 'Gewicht eintragen' }).click()
  await page.getByRole('button', { name: 'Gewicht (kg) erhöhen' }).click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('body-weight-current')).toHaveText(/\d+(,\d+)? kg/)
})

test('Hevy-Import: Vorschau, bestätigen, Training erscheint im Verlauf', async ({ page, request }, testInfo) => {
  const email = `hevy-${testInfo.project.name}@example.com`
  await createUser(request, email, 'hevy-secret-password')
  await login(page, email, 'hevy-secret-password')
  await expect(page.getByRole('heading', { name: /Heute/ })).toBeVisible()
  const header =
    'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe'
  const rows = [
    '"Push","7 Jan 2026, 09:30","7 Jan 2026, 10:30","","Testkurzhantelpresse",,,0,warmup,10,10,,,',
    '"Push","7 Jan 2026, 09:30","7 Jan 2026, 10:30","","Testkurzhantelpresse",,,1,normal,20,8,,,8',
    '"Push","7 Jan 2026, 09:30","7 Jan 2026, 10:30","","Testkurzhantelpresse",,,2,dropset,15,10,,,',
  ]
  await page.goto('/settings')
  await page.getByLabel('Hevy-Export auswählen').setInputFiles({
    name: 'hevy.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([header, ...rows].join('\n')),
  })
  const preview = page.getByTestId('import-preview')
  await expect(preview).toContainText('1 Training, 3 Sätze')
  await expect(preview).toContainText('1 neue Übung wird angelegt')
  await page.getByRole('button', { name: 'Importieren' }).click()
  await expect(page.getByText('1 Training importiert')).toBeVisible()
  await page.goto('/history')
  await expect(page.getByRole('link', { name: /7\. Jan\. 2026.*3 Sätze/ })).toBeVisible()
})
