import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { SAMPLE_AGREEMENT_TEXT } from '../../src/domain/sample'
import { allowSignup, createAccount, openTopic, twoParents, uniqueEmail, waitSaved, type Pair } from './helpers'

test.describe('getting in', () => {
  test('an address that was not invited cannot create an account', async ({ page }) => {
    await createAccount(page, 'Stranger', uniqueEmail('stranger'))
    await expect(page.getByRole('alert')).toContainText('invitation only')
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  })

  test('the responsibility agreement is imported from pasted text, exactly', async ({ page }) => {
    const email = uniqueEmail('owner')
    await allowSignup(email)
    await createAccount(page, 'Alex', email)
    await page.getByLabel('Household name').fill('Paste test')
    await page.getByRole('button', { name: 'Create household' }).click()

    // Pasting from a phone often strips the indentation; the importer must not care.
    await page.getByLabel('Agreement text').fill(SAMPLE_AGREEMENT_TEXT.replace(/^ +/gm, ''))
    await expect(page.getByTestId('import-preview')).toContainText('11 responsibility areas in 4 categories: 5 joint, 3 with one owner, 2 to discuss, 1 outsourced')
    await page.getByRole('radio', { name: 'I’m “You”' }).click()
    await page.getByRole('button', { name: 'Import agreement' }).click()

    // Five joint areas become five protocols; two "Discuss" areas become parenting-time topics.
    await expect(page.getByRole('link', { name: /Joint responsibility protocols/ })).toContainText('0 of 5 agreed')
    await expect(page.getByRole('link', { name: /Parenting and personal time/ })).toContainText('0 of 2 agreed')

    await page.getByRole('link', { name: 'Live', exact: true }).click()
    await expect(page.getByText('This allocation is authoritative')).toBeVisible()
    const dishwasher = page.getByRole('listitem').filter({ hasText: 'Dishwasher' })
    await expect(dishwasher).toContainText('Sam')
    await expect(page.getByRole('listitem').filter({ hasText: 'Garden and lawn' })).toContainText('Alex (“You”)')
    await expect(page.getByRole('listitem').filter({ hasText: 'Floors and surfaces' })).toContainText('Outsource')

    // The original document is kept word for word.
    await page.getByRole('link', { name: 'Household', exact: true }).click()
    await page.getByRole('link', { name: 'Household Responsibility Agreement' }).click()
    await expect(page.locator('pre')).toContainText('Mowing, weeds and watering')
  })
})

test.describe('two parents build an agreement', () => {
  test.describe.configure({ mode: 'serial' })
  let pair: Pair
  const WORDING = 'How we take turns: Week by week, swapping on Sundays'

  test.beforeAll(async ({ browser }) => {
    pair = await twoParents(browser)
  })
  test.afterAll(async () => {
    await Promise.all(pair.contexts.map((c) => c.close()))
  })

  test('a draft is saved automatically and survives a refresh and a change of device', async () => {
    const { alex, sam } = pair
    await alex.getByRole('link', { name: 'Build', exact: true }).click()
    await alex.getByRole('link', { name: /Joint responsibility protocols/ }).click()
    await alex.getByRole('link', { name: /Meal planning/ }).click()
    await expect(alex.getByTestId('topic-status')).toHaveText('Not yet discussed')
    await expect(alex.getByText('Meal planning: Joint')).toBeVisible()

    await alex.getByRole('radio', { name: /Alternate/ }).click()
    await alex.getByLabel('How we take turns').fill('Week by week, swapping on Sundays')
    await waitSaved(alex)
    await expect(alex.getByLabel('Agreement wording')).toHaveValue(`We take turns.\n${WORDING}`)

    await alex.reload()
    await expect(alex.getByLabel('How we take turns')).toHaveValue('Week by week, swapping on Sundays')
    await expect(alex.getByRole('radio', { name: /Alternate/ })).toBeChecked()

    await openTopic(sam, 'joint-protocols', 'protocol-meal-planning')
    await expect(sam.getByLabel('Agreement wording')).toHaveValue(`We take turns.\n${WORDING}`)
    await expect(sam.getByTestId('topic-status')).toHaveText('In discussion')
  })

  test('typing that had not reached the server yet is recovered after a refresh', async () => {
    const { alex } = pair
    const extra = alex.getByLabel('Anything else you agreed')
    await extra.fill('Whoever cooks does not wash up.')
    await alex.reload() // before the autosave delay has passed
    await expect(alex.getByLabel('Anything else you agreed')).toHaveValue('Whoever cooks does not wash up.')
    // ...and it reaches the server, so the other device sees it too.
    await expect(async () => {
      await openTopic(pair.sam, 'joint-protocols', 'protocol-meal-planning')
      await expect(pair.sam.getByLabel('Anything else you agreed')).toHaveValue('Whoever cooks does not wash up.', { timeout: 1500 })
    }).toPass({ timeout: 15_000 })
    await alex.reload()
    await expect(alex.getByLabel('Anything else you agreed')).toHaveValue('Whoever cooks does not wash up.')
  })

  test('one approval is not an agreement; both approvals are', async () => {
    const { alex, sam } = pair
    await alex.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(alex.getByTestId('my-approval')).toContainText('You approved this wording')
    await expect(alex.getByTestId('topic-status')).toHaveText('You’ve approved · waiting for Sam')

    // Not in the handbook while only one of them has approved.
    await alex.goto('/live')
    await expect(alex.getByRole('region', { name: 'Operating protocols' })).toContainText('Nothing agreed yet')
    await expect(alex.getByText(WORDING)).toHaveCount(0)

    await openTopic(sam, 'joint-protocols', 'protocol-meal-planning')
    await expect(sam.getByTestId('topic-status')).toHaveText('Alex has approved · waiting for you')
    await expect(sam.getByTestId('their-approval')).toContainText('Approved this wording')
    await sam.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(sam.getByTestId('topic-status')).toHaveText('Agreed')
    await expect(sam.getByText(/Approved by Alex on .* and Sam on .* · version 1/)).toBeVisible()

    await alex.reload()
    const protocols = alex.getByRole('region', { name: 'Operating protocols' })
    await expect(protocols).toContainText('Meal planning')
    await expect(protocols).toContainText(WORDING)
    await expect(protocols).toContainText('Whoever cooks does not wash up.')
  })

  test('editing after an approval asks for approval again', async () => {
    const { alex, sam } = pair
    await openTopic(alex, 'principles', 'principle-assume-good-intent')
    await alex.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(alex.getByTestId('my-approval')).toBeVisible()

    await openTopic(sam, 'principles', 'principle-assume-good-intent')
    await expect(sam.getByTestId('their-approval')).toContainText('Approved this wording')
    await sam.getByLabel('Agreement wording').fill('When something is missed, we ask before we conclude.')
    await waitSaved(sam)
    await expect(sam.getByTestId('their-approval')).toContainText('Hasn’t approved this wording yet')
    await sam.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(sam.getByTestId('topic-status')).toHaveText('You’ve approved · waiting for Alex')

    await alex.reload()
    await expect(alex.getByRole('button', { name: 'Approve this wording' })).toBeVisible()
    await expect(alex.getByTestId('topic-status')).toHaveText('Sam has approved · waiting for you')
  })

  test('an amendment does not replace the agreement in force', async () => {
    const { alex } = pair
    await openTopic(alex, 'joint-protocols', 'protocol-meal-planning')
    await alex.getByRole('button', { name: 'Propose an amendment' }).click()
    await alex.getByLabel('How we take turns').fill('Fortnight by fortnight')
    await waitSaved(alex)
    await expect(alex.getByTestId('topic-status')).toHaveText('Agreed · amendment in discussion')
    await alex.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(alex.getByTestId('my-approval')).toBeVisible()

    await alex.goto('/live')
    const protocols = alex.getByRole('region', { name: 'Operating protocols' })
    await expect(protocols).toContainText(WORDING)
    await expect(protocols).not.toContainText('Fortnight')
    await expect(protocols).toContainText('A change to this agreement is being discussed')

    await alex.goto('/improve')
    await expect(alex.getByRole('link', { name: /Meal planning/ })).toContainText('Amendment in discussion')
  })

  test('a topic can be set aside, shows as deferred, and can be picked back up', async () => {
    const { sam, alex } = pair
    await openTopic(sam, 'joint-protocols', 'protocol-grocery-shopping')
    await sam.getByRole('button', { name: 'Set aside for later' }).click()
    await sam.getByLabel('A note (optional)').fill('After we have tried the new shop')
    await sam.getByRole('button', { name: 'Set aside', exact: true }).click()
    await expect(sam.getByTestId('topic-status')).toHaveText('Set aside for later')
    await expect(sam.getByRole('button', { name: 'Approve this wording' })).toHaveCount(0)

    await alex.goto('/build/joint-protocols')
    await expect(alex.getByRole('link', { name: /Grocery shopping/ })).toContainText('Set aside for later')
    await alex.goto('/improve')
    await alex.getByRole('link', { name: /Grocery shopping/ }).click()
    await expect(alex.getByText('“After we have tried the new shop”')).toBeVisible()
    await alex.getByRole('button', { name: 'Pick this back up' }).click()
    await expect(alex.getByTestId('topic-status')).toHaveText('In discussion')
    await expect(alex.getByRole('radio', { name: /Divide/ })).toBeVisible()
  })

  test('a declined proposal is recorded apart from agreements', async () => {
    const { alex } = pair
    await openTopic(alex, 'house-rules', 'rule-shoes-off')
    await alex.getByRole('button', { name: 'Decline this proposal' }).click()
    await alex.getByLabel('A note (optional)').fill('Not for visitors')
    await alex.getByRole('button', { name: 'Decline', exact: true }).click()
    await expect(alex.getByTestId('topic-status')).toHaveText('Declined')

    await alex.goto('/live')
    await expect(alex.getByRole('region', { name: 'House rules' })).toContainText('Nothing agreed yet')
    const notAgreed = alex.getByRole('region', { name: 'Not agreed' })
    await expect(notAgreed).toContainText('Shoes off at the door')
    await expect(notAgreed).toContainText('Not for visitors')
  })

  test('skipping a topic leaves it untouched', async () => {
    const { alex } = pair
    await openTopic(alex, 'joint-protocols', 'protocol-outdoor-areas')
    await alex.getByRole('button', { name: 'Next' }).click()
    await expect(alex.getByRole('heading', { level: 1, name: 'House repairs' })).toBeVisible()
    await alex.goto('/build/joint-protocols')
    await expect(alex.getByRole('link', { name: /Outdoor areas/ })).toContainText('Not yet discussed')
  })

  test('the exported agreement is complete and contains no draft wording', async () => {
    const { alex } = pair
    await alex.goto('/live')
    const [download] = await Promise.all([alex.waitForEvent('download'), alex.getByRole('button', { name: 'Markdown' }).click()])
    const markdown = await readFile((await download.path())!, 'utf8')

    expect(markdown).toContain('# The Rivers family: Family Agreement')
    expect(markdown).toContain('## Responsibility allocation')
    expect(markdown).toContain('| Dishwasher | Sam | Load, run and empty |')
    expect(markdown).toContain('| Garden and lawn | Alex (“You”) | Mowing, weeds and watering |')
    expect(markdown).toContain('| Bedtime | Discuss | Bath, story and settling |')
    for (const heading of ['Guiding principles', 'Operating protocols', 'Parenting arrangements', 'House rules', 'House standards', 'Communication and boundaries', 'Infrastructure decisions', 'Implementation plans', 'Not agreed']) {
      expect(markdown, heading).toContain(`## ${heading}`)
    }
    expect(markdown).toContain(`> ${WORDING}`)
    expect(markdown).toMatch(/_Approved by Alex on .+ and Sam on .+ · version 1_/)

    // Drafts, amendments and declined wording never appear as agreements.
    expect(markdown).not.toContain('Fortnight')
    expect(markdown).not.toContain('we ask before we conclude')
    const agreements = markdown.slice(0, markdown.indexOf('## Not agreed'))
    expect(agreements).not.toContain('Shoes off at the door')
    expect(markdown.slice(markdown.indexOf('## Not agreed'))).toContain('Shoes off at the door (Not for visitors)')

    const [backupDownload] = await Promise.all([alex.waitForEvent('download'), alex.getByRole('button', { name: 'Full backup' }).click()])
    const backup = JSON.parse(await readFile((await backupDownload.path())!, 'utf8'))
    expect(backup.format).toBe('common-ground-backup')
    expect(backup.responsibilityAreas).toHaveLength(11)
    expect(backup.versions.map((v: { status: string }) => v.status).sort()).toEqual(['active', 'declined', 'draft', 'draft', 'draft'])
  })
})

test.describe('editing at the same time', () => {
  test('the second writer is shown both versions and chooses; nothing is overwritten silently', async ({ browser }) => {
    const { alex, sam, contexts } = await twoParents(browser, 'The Lake family')
    await openTopic(alex, 'communication', 'rule-taking-a-pause')
    await openTopic(sam, 'communication', 'rule-taking-a-pause')

    await alex.getByLabel('Agreement wording').fill('Alex’s wording: we come back within the hour.')
    await waitSaved(alex)

    // Sam's page has not seen Alex's save yet.
    await sam.getByLabel('Agreement wording').fill('Sam’s wording: we come back the same day.')
    await expect(sam.getByRole('heading', { name: 'You both edited this at the same time' })).toBeVisible()
    await expect(sam.getByTestId('their-version')).toContainText('Alex’s wording: we come back within the hour.')
    await expect(sam.getByLabel('Agreement wording')).toHaveValue('Sam’s wording: we come back the same day.')

    // Until Sam decides, the server still holds Alex's text.
    await alex.reload()
    await expect(alex.getByLabel('Agreement wording')).toHaveValue('Alex’s wording: we come back within the hour.')

    await sam.getByRole('button', { name: 'Keep mine' }).click()
    await waitSaved(sam)
    await alex.reload()
    await expect(alex.getByLabel('Agreement wording')).toHaveValue('Sam’s wording: we come back the same day.')

    // And the other way round: accepting the other person's version.
    await alex.getByLabel('Agreement wording').fill('Alex again.')
    await waitSaved(alex)
    await sam.getByLabel('Agreement wording').fill('Sam again.')
    await expect(sam.getByTestId('their-version')).toContainText('Alex again.')
    await sam.getByRole('button', { name: 'Use their version' }).click()
    await expect(sam.getByLabel('Agreement wording')).toHaveValue('Alex again.')
    await Promise.all(contexts.map((c) => c.close()))
  })
})

test.describe('structured decisions', () => {
  test('a schedule and a photographic standard can be agreed and appear in the handbook', async ({ browser }) => {
    const { alex, sam, contexts } = await twoParents(browser, 'The Hill family')

    // Schedule blocks.
    await openTopic(alex, 'parenting-time', 'schedule-weekday-mornings')
    await alex.getByRole('button', { name: 'Add a time block' }).click()
    for (const day of ['Monday', 'Tuesday', 'Wednesday']) await alex.getByRole('checkbox', { name: day }).click()
    await alex.getByLabel('From').fill('06:30')
    await alex.getByLabel('Until').fill('08:30')
    await alex.getByRole('group', { name: 'Who' }).getByRole('radio', { name: 'Alex' }).click()
    await alex.getByLabel('What time does the morning hand over?').fill('08:30')
    await alex.getByLabel('Agreement wording').fill('Alex is fully on for early mornings at the start of the week.')
    await waitSaved(alex)
    await alex.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(alex.getByTestId('my-approval')).toBeVisible()
    await openTopic(sam, 'parenting-time', 'schedule-weekday-mornings')
    await sam.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(sam.getByTestId('topic-status')).toHaveText('Agreed')

    // Photographic standard.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAYAAAD+Bd/7AAAAFUlEQVR42mNkYPhfz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC',
      'base64',
    )
    await openTopic(sam, 'house-rules', 'standard-kitchen-reset')
    await sam.getByLabel('Add a photograph').setInputFiles({ name: 'kitchen.png', mimeType: 'image/png', buffer: png })
    await sam.getByLabel('Caption').fill('Counters clear, sink empty')
    await sam.getByLabel('Caption').blur()
    await waitSaved(sam)
    await sam.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(sam.getByTestId('my-approval')).toBeVisible()
    await openTopic(alex, 'house-rules', 'standard-kitchen-reset')
    const photo = alex.getByRole('img', { name: 'Counters clear, sink empty', exact: true }).first()
    await expect(photo).toBeVisible()
    // Shown from memory after an authenticated download; never from a public address.
    expect(await photo.getAttribute('src')).toMatch(/^blob:/)
    await alex.getByRole('button', { name: 'Approve this wording' }).click()
    await expect(alex.getByTestId('topic-status')).toHaveText('Agreed')

    await alex.goto('/live')
    await expect(alex.getByRole('region', { name: 'Parenting arrangements' })).toContainText('Mon–Wed 06:30–08:30: Alex · Parenting time')
    await expect(alex.getByRole('region', { name: 'Parenting arrangements' })).toContainText('What time does the morning hand over?')
    await expect(alex.getByRole('region', { name: 'House standards' }).getByRole('img', { name: 'Counters clear, sink empty', exact: true })).toBeVisible()

    // Search narrows the handbook.
    await alex.getByLabel('Search the handbook').fill('sink')
    await expect(alex.getByRole('region', { name: 'House standards' })).toBeVisible()
    await expect(alex.getByRole('region', { name: 'Parenting arrangements' })).toHaveCount(0)
    await Promise.all(contexts.map((c) => c.close()))
  })
})
