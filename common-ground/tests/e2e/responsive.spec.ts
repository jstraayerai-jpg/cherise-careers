import { expect, test } from '@playwright/test'
import { noHorizontalOverflow, openTopic, twoParents, waitSaved } from './helpers'

// Runs on a phone-sized and a desktop-sized screen.

test('every main screen fits its screen and keeps touch targets large', async ({ browser }, testInfo) => {
  const { alex, contexts } = await twoParents(browser, 'The Field family')
  const viewport = testInfo.project.use.viewport ?? { width: 390, height: 664 }
  await alex.setViewportSize(viewport)
  const isPhone = viewport.width < 640

  await openTopic(alex, 'joint-protocols', 'protocol-house-repairs')
  await alex.getByRole('radio', { name: /Lead and support/ }).click()
  await alex.getByRole('group', { name: 'Who leads' }).getByRole('radio', { name: 'Alex' }).click()
  await alex.getByLabel('What support looks like').fill('Sam gets quotes when asked; Alex decides and books.')
  await waitSaved(alex)
  await expect(alex.getByLabel('Agreement wording')).toHaveValue(/Alex leads and Sam supports\./)
  await noHorizontalOverflow(alex)

  for (const path of ['/build', '/build/joint-protocols', '/live', '/live/print', '/improve', '/household']) {
    await alex.goto(path)
    await expect(alex.locator('h1').first()).toBeVisible()
    await noHorizontalOverflow(alex)

    // Anything a thumb is meant to press is at least 44px tall.
    const small = await alex.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=hidden]), textarea, select')]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && !el.classList.contains('sr-only') && r.height < 44
        })
        .map((el) => `${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40)}" ${Math.round(el.getBoundingClientRect().height)}px`),
    )
    expect(small, `small targets on ${path}`).toEqual([])
  }

  // Phones get the tab bar at the bottom; larger screens get it at the top.
  await alex.goto('/build')
  const navs = alex.getByRole('navigation', { name: 'Main' })
  await expect(navs.filter({ visible: true })).toHaveCount(1)
  const box = await navs.filter({ visible: true }).boundingBox()
  expect(box!.y > viewport.height / 2).toBe(isPhone)

  await Promise.all(contexts.map((c) => c.close()))
})
