import { database } from '../server/db.js'
import { listener } from '../server/http.js'
import { journal } from '../server/journal.js'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { local } from '../web/time.js'
import { createHmac, randomUUID } from 'node:crypto'
import { chromium, webkit } from 'playwright'
import { request } from 'node:http'
import assert from 'node:assert/strict'
const token = randomUUID(),
  owner = '246810',
  zone = 'Europe/Moscow',
  url = 'https://planner.example.org'
const instant = new Date('2026-12-21T06:00:00Z')
const now = () => local(zone, instant)
const store = database(':memory:', now, false)
const temp = mkdtempSync(join(tmpdir(), 'ks-mini-'))
const path = join(temp, 'source.sqlite')
const source = new DatabaseSync(path)
source.exec(
  'CREATE TABLE conversation_inputs(id INTEGER PRIMARY KEY, owner INTEGER, channel TEXT, raw_payload TEXT, kind TEXT, transcript TEXT, status TEXT, created REAL)',
)
const sendMessage = (text) =>
  source
    .prepare('INSERT INTO conversation_inputs VALUES (NULL,?,?,?,?,NULL,?,?)')
    .run(
      +owner,
      'telegram',
      JSON.stringify({
        message: {
          text,
          chat: { id: +owner, type: 'private' },
          from: { id: +owner },
          forward_origin: { type: 'hidden_user' },
        },
      }),
      'text',
      'received',
      instant.getTime() / 1000,
    )
store.attach(journal(path, owner, zone))
const key = createHmac('sha256', 'WebAppData').update(token).digest()
const app = listener({
  store,
  info: { zone, telegram: true, harness: true },
  mini: { token: key, owner, url },
})
await new Promise((res) => app.listen(0, '127.0.0.1', res))
const browser =
  process.env.BROWSER === 'webkit'
    ? await webkit.launch()
    : await chromium.launch(process.env.BROWSER === 'bundled' ? {} : { channel: 'chrome' })
const ctx = await browser.newContext({
  locale: 'ru-RU',
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
})
try {
  const page = await ctx.newPage()
  await page.clock.setFixedTime(instant)
  page.setDefaultTimeout(9000)
  const auth_date = Math.floor(Date.now() / 1000),
    user = JSON.stringify({ id: +owner })
  const k = createHmac('sha256', 'WebAppData').update(token).digest()
  const hash = createHmac('sha256', k)
    .update('auth_date=' + auth_date + '\nuser=' + user)
    .digest('hex')
  const raw = new URLSearchParams({ user, hash, auth_date }).toString()
  const launch = new URLSearchParams({
    tgWebAppData: raw,
    tgWebAppPlatform: 'web',
    tgWebAppVersion: '8.0',
  }).toString()
  await ctx.route('**/*', async (route) => {
    const r = route.request()
    if (!r.url().startsWith(url + '/')) return route.abort()
    const headers = { ...r.headers(), host: 'planner.example.org', 'accept-encoding': 'identity' }
    const result = await new Promise((resolve, reject) => {
      const rq = request(
        {
          host: '127.0.0.1',
          port: app.address().port,
          path: new URL(r.url()).pathname,
          method: r.method(),
          headers,
        },
        (res) => {
          const bytes = []
          res.on('data', (x) => bytes.push(x))
          res.on('end', () =>
            resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(bytes) }),
          )
        },
      )
      rq.on('error', reject)
      rq.end(r.postDataBuffer())
    })
    await route.fulfill(result)
  })
  const l = (sel) => page.locator(sel)
  const shots = process.env.SHOTS || 'reports'
  mkdirSync(shots, { recursive: true })
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' })
  }
  await page.addInitScript(() => {
    window.events = []
    window.TelegramWebviewProxy = {
      postEvent(name) {
        window.events.push(name)
      },
    }
  })
  await page.goto(url + '/#' + launch)
  await l('.first').waitFor()
  assert.deepEqual(await page.evaluate(() => window.events), ['web_app_ready', 'web_app_expand'])
  await shot('mini-empty')

  const click = async (action) =>
    l('[data-act="' + action + '"]:visible')
      .first()
      .click()
  await sendMessage('Альбом:\n– Обложка 45 мин\n– Титры 20 мин\nСдать послезавтра в 18:00')
  await l('.incoming').waitFor()
  await shot('mini-message')
  await click('parseMessage')
  await click('close')
  assert.equal(store.state().inbox.length, 1)
  await click('parseMessage')
  await l('#edit').waitFor()
  await shot('mini-review')
  await l('#edit button[type=submit]').click()
  await l('#confirm button[type=submit]').click()
  await l('dialog').waitFor({ state: 'hidden' })
  assert.equal(store.state().inbox.length, 0)
  assert.equal(store.state().projects[0].tasks.length, 2)
  await click('toggle')
  await l('.task.done').waitFor({ state: 'attached' })
  await sendMessage('Альбом сдаём завтра в 17:00')
  await page.reload()
  await click('parseMessage')
  assert.equal(await l('#edit .readonly').count(), 1)
  await l('#edit button[type=submit]').click()
  await l('#confirm button[type=submit]').click()
  await l('dialog').waitFor({ state: 'hidden' })
  assert.equal(store.state().projects.length, 1)
  assert.equal(store.state().inbox.length, 0)
  assert.equal(store.state().projects[0].tasks[0].done, true)
  assert.equal(store.state().projects[0].due.slice(-5), '17:00')
  await page.goto(url + '/?x=2')
  await l('.waiting[role=alert]').waitFor()
  assert.match(await l('.waiting').innerText(), /личного чата/)
  console.log('OK Mini App, private forwards, live refresh, cancel, save, reschedule, anonymous denial')
} finally {
  await browser.close()
  app.close()
  store.close()
  source.close()
  rmSync(temp, { recursive: true, force: true })
}
