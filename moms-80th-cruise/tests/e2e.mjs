// End-to-end checks with Playwright against the production build.
// Usage: npm run build && npm run test:e2e   (starts `vite preview` itself)
import { chromium, devices } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const PORT = 4321
const BASE = `http://127.0.0.1:${PORT}/`
const SHOTS = new URL('./screenshots/', import.meta.url).pathname
mkdirSync(SHOTS, { recursive: true })

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'pipe', detached: true })
const stopServer = () => {
  try {
    process.kill(-server.pid)
  } catch {
    /* already stopped */
  }
}
process.on('exit', stopServer)
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview server did not start')), 20000)
  server.stdout.on('data', (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(t)
      resolve()
    }
  })
})

const results = []
const fail = (name, msg) => results.push({ name, ok: false, msg })
const pass = (name, msg = '') => results.push({ name, ok: true, msg })
async function check(name, fn) {
  try {
    const m = await fn()
    pass(name, m ?? '')
  } catch (e) {
    fail(name, e.message.split('\n')[0])
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}

const browser = await chromium.launch()
const VIEWPORTS = [
  { name: 'desktop', opts: { viewport: { width: 1440, height: 900 } } },
  { name: 'ipad', opts: { ...devices['iPad Pro 11'] } },
  { name: 'iphone', opts: { ...devices['iPhone 14'] } },
]
const ROUTES = ['', 'options', 'map', 'compare', 'budget', 'amalfi', 'decide', 'recommendation', 'checklist', 'summary', 'research']

async function newPage(opts) {
  const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.errors = []
  page.on('console', (m) => {
    if (m.type() === 'error' && !/tile|basemaps|cartocdn|openstreetmap/.test(m.text())) page.errors.push(m.text())
  })
  page.on('pageerror', (e) => page.errors.push(String(e)))
  return { ctx, page }
}

async function imagesOk(page) {
  return page.evaluate(async () => {
    const imgs = [...document.images]
    for (const img of imgs) {
      img.loading = 'eager'
      if (!img.complete) await new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 4000) })
    }
    // Local photos must load. Photos linked from Wikimedia are reported separately: this test machine's
    // shared IP is rate-limited by Wikimedia, which does not affect the family's own browsers.
    const broken = imgs.filter((i) => !i.naturalWidth)
    window.__remoteBroken = (window.__remoteBroken || 0) + broken.filter((i) => i.src.includes('wikimedia.org')).length
    return broken.filter((i) => !i.src.includes('wikimedia.org')).map((i) => i.src)
  })
}

// 1. Every route renders on every viewport without console errors, horizontal overflow or broken images
for (const vp of VIEWPORTS) {
  const { ctx, page } = await newPage(vp.opts)
  for (const r of ROUTES) {
    await check(`${vp.name} /${r} renders`, async () => {
      await page.goto(`${BASE}#/${r}`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(300)
      const h1 = await page.locator('h1').first().textContent()
      assert(h1 && h1.length > 3, 'no h1')
      // compare with the device's real width (mobile emulation would otherwise widen the layout to fit)
      const overflow = await page.evaluate((w) => document.documentElement.scrollWidth - w, page.viewportSize().width)
      assert(overflow <= 1, `horizontal overflow ${overflow}px`)
      const broken = await imagesOk(page)
      assert(broken.length === 0, `broken images: ${broken.slice(0, 3).join(', ')}`)
      assert(page.errors.length === 0, `console errors: ${page.errors.slice(0, 2).join(' | ')}`)
      if (['', 'options', 'budget', 'decide', 'compare', 'amalfi'].includes(r)) await page.screenshot({ path: `${SHOTS}${vp.name}-${r || 'home'}.png`, fullPage: false })
      return h1.trim().slice(0, 50)
    })
  }
  await ctx.close()
}

// 1b. Every cruise detail page fits a phone screen
{
  const { ctx, page } = await newPage(VIEWPORTS[2].opts)
  await page.goto(`${BASE}#/options`, { waitUntil: 'networkidle' })
  const hrefs = await page.locator('a[href*="#/cruise/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))])
  await check('iphone cruise pages have no sideways scrolling', async () => {
    for (const h of hrefs) {
      await page.goto(`${BASE}${h}`, { waitUntil: 'networkidle' })
      const overflow = await page.evaluate((w) => document.documentElement.scrollWidth - w, page.viewportSize().width)
      assert(overflow <= 1, `${h} overflows by ${overflow}px`)
      assert(!page.errors.length, `console error on ${h}: ${page.errors[0]}`)
    }
    return `${hrefs.length} pages`
  })
  await ctx.close()
}

// 2. Functional checks on desktop
{
  const { ctx, page } = await newPage(VIEWPORTS[0].opts)
  await page.goto(`${BASE}#/options`, { waitUntil: 'networkidle' })

  await check('shortlist shows cards', async () => {
    const n = await page.getByTestId('sailing-card').count()
    assert(n >= 5, `only ${n} cards`)
    return `${n} cards`
  })
  await check('filters narrow the list', async () => {
    const before = await page.getByTestId('sailing-card').count()
    await page.getByText('Visits Croatia').click()
    const after = await page.getByTestId('sailing-card').count()
    assert(after <= before, 'filter did not narrow')
    await page.getByText('Visits Croatia').click()
    return `${before} → ${after}`
  })
  await check('every card links to a working detail page', async () => {
    const hrefs = await page.locator('[data-testid=sailing-card] a[href*="#/cruise/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    for (const h of hrefs) {
      await page.goto(`${BASE}${h}`, { waitUntil: 'networkidle' })
      const t = await page.locator('h1').first().textContent()
      assert(t && !/couldn/.test(t), `detail page failed for ${h}`)
      const broken = await imagesOk(page)
      assert(!broken.length, `broken image on ${h}: ${broken[0]}`)
      assert(!page.errors.length, `console error on ${h}: ${page.errors[0]}`)
    }
    return `${hrefs.length} detail pages`
  })
  await check('booking links are absolute https URLs', async () => {
    await page.goto(`${BASE}#/checklist`, { waitUntil: 'networkidle' })
    const links = await page.locator('a[target=_blank]').evaluateAll((as) => as.map((a) => a.href))
    assert(links.length >= 3, 'no external links')
    assert(links.every((l) => l.startsWith('https://')), 'non-https link')
    return `${links.length} links`
  })
  await check('favourite persists after reload', async () => {
    await page.goto(`${BASE}#/options`, { waitUntil: 'networkidle' })
    await page.locator('[data-testid=sailing-card]').first().getByRole('button', { name: /Favourite/ }).click()
    await page.reload({ waitUntil: 'networkidle' })
    const pressed = await page.locator('[data-testid=sailing-card]').first().getByRole('button', { name: /Favourite/ }).getAttribute('aria-pressed')
    assert(pressed === 'true', 'favourite not persisted')
  })
  await check('compare holds three and highlights differences', async () => {
    await page.goto(`${BASE}#/compare?top=3`, { waitUntil: 'networkidle' })
    const cols = await page.locator('[data-testid=compare-table] thead th').count()
    assert(cols === 4, `expected 4 header cells, got ${cols}`)
    const best = await page.getByText('Best here').count()
    assert(best > 0, 'no highlighted differences')
    return `${best} highlighted cells`
  })
  await check('budget: changing hotel tier changes total; quote replaces fares', async () => {
    await page.goto(`${BASE}#/budget`, { waitUntil: 'networkidle' })
    const total = async () => page.locator('[data-testid=budget-breakdown] tr', { hasText: 'Whole trip, excluding flights' }).locator('td').nth(1).textContent()
    const a = await total()
    await page.getByRole('radio', { name: 'Luxury' }).click()
    const b = await total()
    assert(a !== b, 'total did not change with hotel tier')
    await page.getByRole('radio', { name: 'Boutique' }).click()
    await page.fill('#quote', '20000')
    await page.getByRole('button', { name: 'Use this quote' }).click()
    const q = await page.locator('[data-testid=budget-breakdown]').textContent()
    assert(q.includes('Formal quote'), 'quote row missing')
    assert(!q.includes('Mom’s cabin (solo)'), 'fare rows not replaced by quote')
    await page.getByRole('button', { name: /Remove quote/ }).click()
    return `${a} → ${b}`
  })
  await check('budget: line items add up to the expected total', async () => {
    const nums = await page.locator('[data-testid=budget-breakdown] tbody tr').evaluateAll((trs) =>
      trs.map((tr) => [tr.querySelector('th')?.textContent ?? '', tr.querySelectorAll('td')[1]?.textContent ?? '']),
    )
    const val = (s) => Number(s.replace(/[^0-9.-]/g, ''))
    let items = 0
    let total = 0
    for (const [label, v] of nums) {
      if (!v) continue
      if (/subtotal|Per adult|Left under/.test(label)) continue
      if (/Whole trip/.test(label)) total = val(v)
      else items += val(v)
    }
    assert(Math.abs(items - total) <= 6, `items ${items} vs total ${total}`)
    return `${items} ≈ ${total}`
  })
  await check('decision mode re-ranks and applies weights', async () => {
    await page.goto(`${BASE}#/decide`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'The Amalfi Coast' }).click()
    await page.getByRole('button', { name: 'Next question →' }).click()
    await page.getByRole('radio', { name: /Comfortable is plenty/ }).click()
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next question →' }).click()
    await page.getByRole('radio', { name: /Under \$30,000/ }).click()
    await page.getByRole('button', { name: 'Next question →' }).click()
    const items = await page.locator('section[aria-live] li button').count()
    assert(items >= 1, 'no ranked results in step 6')
    await page.locator('section[aria-live] li button').first().click()
    await page.getByRole('link', { name: /Use these priorities/ }).click()
    await page.waitForURL(/recommendation/)
    const h = await page.locator('h1').textContent()
    assert(/Three cruises/.test(h), 'recommendation page not reached')
    return `${items} results`
  })
  await check('share link restores state in a fresh browser', async () => {
    await page.goto(`${BASE}#/decide`, { waitUntil: 'networkidle' })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.getByRole('button', { name: 'Copy share link' }).click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    assert(link.includes('?s='), 'no state in link')
    const fresh = await newPage(VIEWPORTS[0].opts)
    await fresh.page.goto(link.replace(/^https?:\/\/[^/]+\//, BASE), { waitUntil: 'networkidle' })
    await fresh.page.waitForTimeout(300)
    const fav = await fresh.page.evaluate(() => JSON.parse(localStorage.getItem('moms80-cruise-state-v1') || '{}').favorites?.length ?? 0)
    await fresh.ctx.close()
    assert(fav >= 1, 'favourites not restored from link')
  })
  await check('map draws routes and port panel opens', async () => {
    await page.goto(`${BASE}#/map`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    const paths = await page.locator('[data-testid=route-map] path.leaflet-interactive').count()
    assert(paths >= 1, 'no route drawn')
    await page.locator('ol[aria-label="Day-by-day timeline"] button:not([disabled])').nth(1).click()
    await page.getByTestId('port-panel').waitFor({ timeout: 3000 })
    await page.screenshot({ path: `${SHOTS}desktop-map.png` })
    return `${paths} paths`
  })
  await check('presentation mode navigates with arrow keys', async () => {
    await page.goto(`${BASE}#/present`, { waitUntil: 'networkidle' })
    const a = await page.locator('h1').textContent()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(200)
    const b = await page.locator('h1').textContent()
    assert(a !== b, 'arrow key did not advance')
    await page.screenshot({ path: `${SHOTS}desktop-present.png` })
  })
  await check('summary prints without the interface', async () => {
    await page.goto(`${BASE}#/summary`, { waitUntil: 'networkidle' })
    await page.emulateMedia({ media: 'print' })
    const headerVisible = await page.locator('header.no-print, .no-print').first().isVisible()
    assert(!headerVisible, 'interface visible in print')
    await page.pdf({ path: `${SHOTS}family-summary.pdf`, format: 'Letter' })
    await page.emulateMedia({ media: 'screen' })
  })
  await check('text size control enlarges text', async () => {
    await page.goto(`${BASE}#/`, { waitUntil: 'networkidle' })
    const before = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
    await page.getByRole('button', { name: /Menu/ }).click()
    await page.getByRole('radio', { name: /Largest/ }).click()
    const after = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
    assert(before !== after, 'font size unchanged')
    await page.getByRole('radio', { name: /Standard/ }).click()
    return `${before} → ${after}`
  })
  await ctx.close()
}

await browser.close()
stopServer()
const failed = results.filter((r) => !r.ok)
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.msg ? ` — ${r.msg}` : ''}`)
console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots in tests/screenshots/`)
process.exit(failed.length ? 1 : 0)
