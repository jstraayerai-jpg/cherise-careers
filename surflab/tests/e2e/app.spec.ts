import { devices, expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CLIP = fileURLToPath(new URL('./fixtures/clip.webm', import.meta.url))

async function loadSample(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try with fictional sample' }).click()
  await expect(page.getByLabel("Today's briefing")).toBeVisible()
}

async function mockAiConfigured(page: Page) {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { configured: true, tokenRequired: false, provider: 'anthropic', model: 'test-model' } }))
}

const originalText = (page: Page) => page.getByTestId('original-text').evaluate((el) => el.textContent)

test('first run is explicitly empty and says what needs configuring', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('SurfLab starts empty, on purpose.')).toBeVisible()
  await expect(page.getByText('No coaching in SurfLab yet')).toBeVisible()
  await page.goto('/settings')
  await expect(page.getByText('Needs a server key')).toBeVisible()
  await expect(page.getByText('Needs Supabase')).toBeVisible()
  await expect(page.getByText('Visual Intelligence Pipeline')).toBeVisible()
})

test('a dictated entry is kept word for word, structured offline, and survives reload', async ({ page }) => {
  const entry =
    'Ocean, lefts at the point. Worked on the cutback.\nLeading arm dropped again on most waves!  Felt rushed.\n\nWhy do I open my shoulders too early? Maybe I need more speed first.'
  await page.goto('/log')
  await page.getByLabel('Session entry').fill(entry)
  await page.reload()
  await expect(page.getByLabel('Session entry')).toHaveValue(entry) // draft kept on device
  await page.getByRole('button', { name: 'Save session' }).click()
  await expect(page).toHaveURL(/\/sessions\/ses/)
  expect(await originalText(page)).toBe(entry)
  await expect(page.getByText('Offline rules')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Open questions' })).toBeVisible()
  await expect(page.getByText('Why do I open my shoulders too early?', { exact: true })).toBeVisible()

  await page.reload()
  expect(await originalText(page)).toBe(entry)
  await page.getByRole('button', { name: 'Looks right' }).click()
  await expect(page.getByText('Reviewed', { exact: true })).toBeVisible()

  await page.goto('/log')
  await expect(page.getByLabel('Session entry')).toHaveValue('')
  await page.goto('/sessions')
  await expect(page.getByText('Ocean, lefts at the point.')).toBeVisible()
})

test('briefing gives one objective, then the session records how it went', async ({ page }) => {
  await loadSample(page)
  const card = page.getByLabel("Today's briefing")
  await expect(card.getByRole('heading', { name: 'Get genuinely low in the forehand bottom turn' })).toBeVisible()
  await expect(card.getByText('Why this:')).toBeVisible()
  await expect(card.locator('ol li')).toHaveCount(2) // cues, never more than three
  await card.getByRole('button', { name: 'Go surf with this' }).click()
  await expect(card.getByText('In focus today')).toBeVisible()

  await card.getByRole('link', { name: 'Log session' }).click()
  await expect(page.getByRole('button', { name: /Get genuinely low/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Session entry').fill('Rights at the pool. Stayed low through most bottom turns, but stood up tall on the bigger ones.')
  await page.getByRole('button', { name: 'Save session' }).click()
  await expect(page).toHaveURL(/\/sessions\/ses/)
  await page.getByRole('radio', { name: 'Partly' }).click()
  // The UI only shows the choice once IndexedDB has committed it; reloading before that would test nothing.
  await expect(page.getByRole('radio', { name: 'Partly' })).toHaveAttribute('aria-checked', 'true')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Partly' })).toHaveAttribute('aria-checked', 'true')
  await page.goto('/progress/objective/obj_sample_bt')
  await expect(page.getByText('Partly')).toBeVisible()
})

test('coaching is ingested with provenance and found again by search and the coach', async ({ page }) => {
  await page.goto('/knowledge/add')
  await page.getByLabel('Author', { exact: true }).fill('Sam Coach')
  await page.getByLabel('Title').fill('Notes from the pool day')
  await page
    .getByLabel('Text, exactly as written')
    .fill('Your cutback is opening too early. Keep the leading arm pointed at the foam until the rebound.\n\nCompress more before the bottom turn.')
  await page.getByRole('button', { name: 'Save source' }).click()

  const review = page.getByRole('dialog', { name: 'Review extracted items' })
  await expect(review).toBeVisible()
  await expect(review.getByText('Offline rules')).toBeVisible()
  await review.getByRole('button', { name: /Save \d+ items/ }).click()
  // Wait for the committed state (the sheet closes after the write), not the badge inside the sheet.
  await expect(review).toBeHidden()
  await expect(page.getByText('Coach · quote').first()).toBeVisible()

  await page.goto('/knowledge')
  await page.getByLabel('Search knowledge').fill('roundhouse')
  await expect(page.getByRole('link', { name: /Your cutback is opening too early/ }).first()).toBeVisible()

  await page.goto('/coach')
  await page.getByLabel('Ask your coach').fill('What did Sam tell me about the cutback?')
  await page.getByRole('button', { name: 'Ask' }).click()
  const answer = page.getByLabel('Coach answer').last()
  await expect(answer.getByText('From your records')).toBeVisible()
  await expect(answer.getByRole('link', { name: /Sam Coach/ }).first()).toBeVisible()
  await expect(answer.getByText('Offline answer: search and rules')).toBeVisible()
})

test('AI coach answers are checked: invented citations are dropped and shown as unsourced', async ({ page }) => {
  await mockAiConfigured(page)
  await page.route('**/api/ai/coach', async (r) => {
    const body = r.request().postDataJSON() as { records: { id: string }[] }
    const real = body.records.find((x) => x.id === 'item:itm_sample_1')!.id
    await r.fulfill({
      json: {
        result: {
          answer: 'Stay low until you see the lip.',
          known: [
            { text: 'Bend at the knees and waist.', refs: [real, 'item:made_up'] },
            { text: 'Your coach rated your turns 9 out of 10.', refs: ['session:nope'] },
          ],
          inferred: ['Compression probably limits the bottom turn.'],
          gaps: ['The sample video analysis is not in SurfLab.'],
        },
        provider: 'anthropic',
        model: 'test-model',
      },
    })
  })
  await loadSample(page)
  await page.goto('/coach')
  await page.getByLabel('Ask your coach').fill('What did Alex say about my bottom turn?')
  await page.getByRole('button', { name: 'Ask' }).click()
  const answer = page.getByLabel('Coach answer').last()
  await expect(answer.getByText('AI answer, citations checked')).toBeVisible()
  await expect(answer.getByText('2 citations removed: not found in your records')).toBeVisible()
  await expect(answer.getByText('Your coach rated your turns 9 out of 10. (no source found for this)')).toBeVisible()
  await expect(answer.getByText('Inference, not in your records')).toBeVisible()
  await expect(answer.getByRole('link', { name: /Alex Example/ })).toHaveCount(1)
})

test('when the AI rejects the request, the session is still saved and structured offline', async ({ page }) => {
  await mockAiConfigured(page)
  await page.route('**/api/ai/structure', (r) => r.fulfill({ status: 401, json: { error: 'unauthorized', message: 'The access passphrase is missing or wrong.' } }))
  await page.goto('/log')
  await page.getByLabel('Session entry').fill('Short session. Bottom turns felt better.')
  await page.getByRole('button', { name: 'Save session' }).click()
  await expect(page.getByText('The access passphrase was rejected. Used the offline engine instead.')).toBeVisible()
  await expect(page).toHaveURL(/\/sessions\/ses/)
  await expect(page.getByText('Offline rules')).toBeVisible()
})

test('blocked storage shows a clear error instead of a broken app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: {
        open() {
          const req: { error?: unknown; onerror?: () => void } = {}
          setTimeout(() => {
            req.error = new Error('Simulated: storage blocked')
            req.onerror?.()
          }, 0)
          return req
        },
      },
    })
  })
  await page.goto('/')
  await expect(page.getByText('SurfLab could not open its storage')).toBeVisible()
  await expect(page.getByText('Simulated: storage blocked')).toBeVisible()
})

test('skill states are set by hand with a reason, and kept in history', async ({ page }) => {
  await page.goto('/progress/skill/cut-fh')
  await page.getByRole('button', { name: 'Change state' }).click()
  const sheet = page.getByRole('dialog', { name: 'Where is it now?' })
  await sheet.getByRole('radio', { name: /^Executing/ }).click()
  await sheet.getByLabel('Reason').fill('Landed three in a row at the pool')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByText('Landed three in a row at the pool')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Landed three in a row at the pool')).toBeVisible()
  await page.goto('/progress/history')
  await expect(page.getByText('Not yet assessed → Executing')).toBeVisible()
})

test('backup exports without the passphrase and restores on another device', async ({ page, browser }) => {
  await loadSample(page)
  await page.goto('/settings')
  const dl = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export backup' }).click()
  const file = await (await dl).path()
  const json = readFileSync(file, 'utf8')
  expect(json).toContain('surflab-backup')
  expect(json).not.toContain('accessToken')

  const other = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1 })
  const p2 = await other.newPage()
  await p2.goto('http://127.0.0.1:4180/settings')
  await p2.getByLabel('Import file').setInputFiles(file)
  await expect(p2.getByText(/Backup imported/)).toBeVisible()
  await p2.goto('http://127.0.0.1:4180/knowledge')
  await expect(p2.getByText('Sample written feedback (fictional)')).toBeVisible()
  await other.close()
})

test('footage: a clip stays on the device, a tagged moment keeps a frame, and moments compare by skill', async ({ page }) => {
  await page.goto('/footage')
  await page.getByRole('button', { name: 'Add clip' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Add a clip' })
  await sheet.getByLabel('Video file').setInputFiles(CLIP)
  await sheet.getByLabel('Title').fill('Test clip')
  await sheet.getByRole('button', { name: 'Add clip' }).click()
  await expect(page).toHaveURL(/\/footage\/ftg/)
  const video = page.locator('video')
  await expect(video).toBeVisible()
  await video.evaluate(
    (v: HTMLVideoElement) =>
      new Promise<void>((res) => {
        v.addEventListener('seeked', () => res(), { once: true })
        v.currentTime = 1.2
      }),
  )
  await page.getByRole('button', { name: /Mark moment/ }).click()
  const mark = page.getByRole('dialog', { name: 'Mark moment' })
  await mark.getByLabel('What is it?').fill('Cutback')
  await mark.getByLabel('Skill').selectOption('cut-fh')
  await mark.getByRole('button', { name: 'Save moment' }).click()
  await expect(page.getByRole('img', { name: 'Cutback' })).toBeVisible()

  await page.goto('/footage/compare?skill=cut-fh')
  const img = page.getByRole('img', { name: /Cutback/ })
  await expect(img).toBeVisible()
  expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
})
