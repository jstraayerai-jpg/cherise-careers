import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import pg from 'pg'
import { loadEnv } from 'vite'

const env = loadEnv('test', process.cwd(), '')
export const PASSWORD = 'correct-horse-battery'

let counter = 0
export function uniqueEmail(name: string): string {
  counter += 1
  return `${name.toLowerCase()}-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 6)}@example.test`
}

export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: env.CG_DB_URL })
  await client.connect()
  try {
    return (await client.query<T>(text, params)).rows
  } finally {
    await client.end()
  }
}

/** Lets one address past the invite gate, standing in for "the very first account". */
export async function allowSignup(email: string): Promise<void> {
  await sql('insert into private.signup_allowlist (email) values ($1) on conflict do nothing', [email])
}

export async function createAccount(page: Page, name: string, email: string): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByLabel('Your first name').fill(name)
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
}

export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

export interface Pair {
  alex: Page
  sam: Page
  contexts: BrowserContext[]
  alexEmail: string
  samEmail: string
}

/**
 * Two parents, each in their own browser context (their own "device"), sharing
 * one household with the fictional sample content imported.
 */
export async function twoParents(browser: Browser, householdName = 'The Rivers family'): Promise<Pair> {
  const alexContext = await browser.newContext()
  const samContext = await browser.newContext()
  const alex = await alexContext.newPage()
  const sam = await samContext.newPage()
  const alexEmail = uniqueEmail('alex')
  const samEmail = uniqueEmail('sam')

  await allowSignup(alexEmail)
  await createAccount(alex, 'Alex', alexEmail)
  await alex.getByLabel('Household name').fill(householdName)
  await alex.getByRole('button', { name: 'Create household' }).click()
  await alex.getByRole('button', { name: 'Use sample content' }).click()
  await expect(alex.getByRole('link', { name: /Joint responsibility protocols/ })).toBeVisible()

  await alex.getByRole('link', { name: 'Household', exact: true }).click()
  await alex.getByLabel('Their e-mail address').fill(samEmail)
  await alex.getByRole('button', { name: 'Invite', exact: true }).click()
  await expect(alex.getByText(samEmail)).toBeVisible()

  await createAccount(sam, 'Sam', samEmail)
  await sam.getByRole('button', { name: `Join ${householdName}` }).click()
  await expect(sam.getByRole('heading', { name: householdName })).toBeVisible()

  return { alex, sam, contexts: [alexContext, samContext], alexEmail, samEmail }
}

export async function openTopic(page: Page, moduleKey: string, topicKey: string): Promise<void> {
  await page.goto(`/build/${moduleKey}/${topicKey}`)
  await expect(page.getByTestId('topic-status')).toBeVisible()
}

export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-indicator')).toHaveAttribute('data-state', 'saved')
}

export async function noHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `page ${page.url()} scrolls sideways`).toBeLessThanOrEqual(1)
}
