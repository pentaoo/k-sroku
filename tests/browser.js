import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { chromium, webkit } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { database } from '../server/db.js'
import { listener } from '../server/http.js'

const local = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost/').pathname
  const name = path === '/' ? 'index.html' : path.slice(1)
  const type = {
    js: 'text/javascript',
    html: 'text/html',
    css: 'text/css',
    svg: 'image/svg+xml',
    webmanifest: 'application/manifest+json',
    woff2: 'font/woff2',
  }
  try {
    if (!/^[a-z0-9.-]+$/.test(name)) throw Error()
    const body = readFileSync('docs/' + name)
    res.writeHead(200, { 'Content-Type': type[name.split('.').at(-1)] || 'image/png' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
const fixed = () => '2026-12-21T14:30'
const db = database(':memory:', fixed)
const api = listener({ store: db, info: { zone: 'Europe/Moscow' } })
const start = (server) =>
  new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port + '/')),
  )
const dir = process.env.SHOTS || 'reports'
mkdirSync(dir, { recursive: true })
const browser =
  process.env.BROWSER === 'webkit'
    ? await webkit.launch()
    : await chromium.launch(process.env.BROWSER === 'bundled' ? {} : { channel: 'chrome' })
const results = []
async function check(url, width, kind) {
  const ctx = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width, height: width < 701 ? 844 : 960 },
    timezoneId: 'Europe/Moscow',
    hasTouch: width < 701,
    acceptDownloads: true,
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(4200)
  await page.clock.setFixedTime(new Date('2026-12-21T11:30:00Z'))
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 210))
  })
  const $ = (s) => page.locator(s)
  const act = async (name) =>
    $(((await $('dialog').isVisible()) ? 'dialog ' : '') + '[data-act="' + name + '"]:visible')
      .first()
      .click()
  const form = (id) => $('#' + id + ' button[type=submit]').click()
  const fit = async (tag) => {
    await page.waitForTimeout(170)
    const off = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('dialog[open]')].map(
        (e) => e.scrollWidth - e.clientWidth,
      ),
    )
    assert.ok(
      off.every((n) => n <= 1),
      kind + ' ' + width + ' ' + tag + ' overflow ' + off,
    )
    if ([1440, 390, 320].includes(width) && kind === 'pwa')
      await page.screenshot({ path: dir + '/' + tag + '-' + width + '.png', animations: 'disabled' })
  }
  const audit = async (label) => {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    if (result.violations.length) {
      const desc = result.violations.map((i) => [
        i.id,
        i.nodes.length,
        ...i.nodes.slice(0, 2).map((n) => n.target),
      ])
      console.log('a11y', label, desc)
      writeFileSync(dir + '/audit-' + label + '.json', JSON.stringify(result.violations, null, 2))
      results.push(...desc)
    }
  }
  try {
    await page.goto(url)
    await $('.dayhead').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await fit('home')
    if (kind === 'pwa' && [390, 1440].includes(width)) await audit('home' + width)
    assert.equal(await $('.task').count(), 6)
    assert.equal(await $('.task:visible').count(), 4)
    await act('filter')
    assert.equal(await $('.task:visible').count(), 6)
    await act('filter')
    await act('calendar')
    await act('monthNext')
    await act('monthBack')
    await act('close')
    await act('dayMenu')
    await act('quick')
    await act('timer')
    assert.match(await $('#timer').innerText(), /15:00/)
    await act('stopTimer')
    await act('week')
    await fit('week')
    await act('projects')
    await fit('projects')
    await act('notes')
    await fit('notes')
    await act('today')
    await act('search')
    await $('#query').fill('логотип')
    assert.equal(await $('#found .tile').count(), 1)
    await page.keyboard.press('Escape')
    await act('dayMenu')
    await act('settings')
    await fit('settings')
    await act('install')
    await fit('install')
    await act('close')
    await act('add')
    await fit('new')
    await act('example')
    await form('intake')
    await fit('edit')
    if (kind === 'pwa' && width === 390) await audit('edit')
    assert.equal(await $('#jobs [name=job]').count(), 3)
    await form('edit')
    await fit('confirm')
    await form('confirm')
    await $('dialog').waitFor({ state: 'hidden' })
    await $('.task').first().waitFor()
    assert.equal(await $('.task').count(), 3)
    await act('toggle')
    await $('.task.done').first().waitFor({ state: 'attached' })
    await page.reload()
    await $('.task.done').first().waitFor({ state: 'attached' })
    await act('add')
    await $('#intake textarea').fill('Сайт журнала сдаём сегодня в 17:00')
    await form('intake')
    await $('#edit').waitFor()
    assert.equal(await $('#edit [name=time]').inputValue(), '17:00')
    assert.equal(await $('#jobs .readonly').count(), 1)
    await fit('move')
    await form('edit')
    await form('confirm')
    await $('dialog').waitFor({ state: 'hidden' })
    assert.equal(await $('.task.done').count(), 1)
    await act('dayMenu')
    await act('history')
    assert.match(await $('.change').first().innerText(), /→/)
    await act('today')
    await act('dayMenu')
    const next = page.waitForEvent('download')
    await act('export')
    const ics = await next
    assert.equal(readFileSync(await ics.path(), 'utf8').match(/BEGIN:VEVENT/g).length, 2)
    await act('close')
    await act('add')
    await $('#intake textarea').fill('Идея: Сохранить <b>текст</b> & знак')
    await form('intake')
    await form('noteForm')
    await $('dialog').waitFor({ state: 'hidden' })
    assert.equal(await $('.note b').count(), 0)
    assert.match(await $('.note p').innerText(), /<b>/)
    await act('dayMenu')
    await act('settings')
    await act('blocks')
    await act('newBlock')
    await $('[name=title]').fill('Лекция')
    await form('blockForm')
    await $('dialog').waitFor({ state: 'hidden' })
    assert.match(await $('.event').innerText(), /Лекция/)
    await act('dayMenu')
    await act('newBlock')
    await $('[name=title]').fill('Обсуждение')
    await $('[name=from]').fill('14:30')
    await $('[name=to]').fill('15:00')
    await form('blockForm')
    await $('#moveForEvent').waitFor()
    await form('moveForEvent')
    await $('dialog').waitFor({ state: 'hidden' })
    assert.equal(await $('.event').count(), 2)
    await act('dayMenu')
    await act('settings')
    const download = page.waitForEvent('download')
    await act('backup')
    const copy = await download
    assert.equal(JSON.parse(readFileSync(await copy.path(), 'utf8')).projects.length, 1)
    await act('clear')
    await act('accept')
    await $('.empty').waitFor()
    await act('dayMenu')
    await act('settings')
    const chooser = page.waitForEvent('filechooser')
    await act('restore')
    await (
      await chooser
    ).setFiles({
      name: 'copy.json',
      mimeType: 'application/json',
      buffer: readFileSync(await copy.path()),
    })
    await act('accept')
    await $('.task.done').first().waitFor({ state: 'attached' })
    if (kind === 'pwa') {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
      await ctx.setOffline(true)
      await page.reload()
      await $('.task.done').first().waitFor({ state: 'attached' })
      await $('.task:not(.done) .check').first().click()
      await page.waitForFunction(() => document.querySelectorAll('.task.done').length === 2)
      await page.reload()
      await $('.task.done').first().waitFor({ state: 'attached' })
      assert.equal(await $('.task.done').count(), 2)
      await ctx.setOffline(false)
    }
    assert.deepEqual(errors, [])
    console.log('OK', kind, width)
  } catch (e) {
    console.error('FAILED', kind, width, (await $('body').innerText()).slice(-500))
    await page.screenshot({ path: dir + '/failed.png' })
    throw e
  } finally {
    await ctx.close()
  }
}
try {
  const pwa = await start(local)
  const live = await start(api)
  if (process.env.TEST_URL) await check(process.env.TEST_URL, 390, 'pwa')
  else {
    for (const w of process.env.BROWSER === 'webkit' ? [390, 1280] : [390, 1440, 320, 768, 960, 1150])
      await check(pwa, w, 'pwa')
    await check(live, 1280, 'server')
    await check(pathToFileURL('dist/K-sroku.html').href, 390, 'portable')
  }
  assert.equal(results.length, 0, 'Проверьте отчёты доступности')
} finally {
  await browser.close()
  local.close()
  api.close()
  db.close()
}
