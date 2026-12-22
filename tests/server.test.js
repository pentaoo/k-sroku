import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { database } from '../server/db.js'
import { listener } from '../server/http.js'
import { telegram, verified } from '../server/telegram.js'
import { extract, readResult } from '../server/local.js'
import { preview } from '../web/model.js'
import { parseInput } from '../web/intake.js'

const now = () => '2026-12-21T10:00'
const testOwner = '12345'
const blank = () => database(':memory:', now, false)
const token = 'token-only-for-automated-tests'
const saveNote = { type: 'note', value: { id: 'note', body: 'Черновик', kind: 'idea' } }
test('SQLite сохраняет данные между открытиями и отклоняет старую версию', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ks-test-'))
  try {
    const path = join(dir, 'test.sqlite')
    let store = database(path, now, false)
    store.change(saveNote, 0)
    store.close()
    store = database(path, now)
    assert.equal(store.state().notes[0].body, 'Черновик')
    assert.throws(
      () => store.change({ type: 'clear' }, 0),
      (e) => e.status === 409,
    )
    assert.equal(store.state().notes[0].body, 'Черновик')
    store.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('реальный HTTP, версия, повторный расчёт расписания, отказ чужому сайту и раздача только ресурсов', async (t) => {
  const store = blank()
  const app = listener({ store, info: { zone: 'Europe/Moscow' } })
  await new Promise((res) => app.listen(0, '127.0.0.1', res))
  t.after(() => {
    app.close()
    store.close()
  })
  const base = 'http://127.0.0.1:' + app.address().port
  const send = (payload, origin = base, path = '/api/change') =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-KS': '1' },
      body: JSON.stringify(payload),
    })
  assert.match(await (await fetch(base)).text(), /data-mode="server"/)
  assert.equal((await fetch(base + '/.env')).status, 404)
  assert.equal((await fetch(base + '/server/main.js')).status, 404)
  assert.equal((await fetch(base + '/api/state')).status, 403)
  assert.equal((await send({}, 'https://example.com')).status, 403)
  assert.equal((await send({}, base, '/api/voice')).status, 415)
  const parsed = parseInput('– Статья 45 мин\n– Правки 20 мин\nСдать завтра', now())
  const p = { ...parsed, id: 'p', color: 0, flex: false }
  const cmd = { type: 'plan', value: p, shown: '12:30' }
  assert.equal((await send({ cmd, rev: 0 })).status, 400)
  assert.equal(store.state().projects.length, 0)
  cmd.shown = preview(store.state(), p, now())
    .tasks.map((t) => t.start)
    .join()
  assert.equal((await send({ cmd, rev: 0 })).status, 200)
  assert.equal((await send({ cmd, rev: 0 })).status, 409)
  assert.equal(
    (await (await send({}, base, '/api/state')).json()).state.projects[0].tasks[1].start,
    '2026-12-21T10:50',
  )
})
test('Mini App принимает только недавний подписанный запуск владельца', () => {
  const ts = 1797849300,
    user = JSON.stringify({ id: +testOwner, first_name: 'Тест' })
  const k = createHmac('sha256', 'WebAppData').update(token).digest()
  const hash = createHmac('sha256', k)
    .update('auth_date=' + ts + '\nuser=' + user)
    .digest('hex')
  const value = new URLSearchParams({ user, auth_date: ts, hash }).toString()
  assert.ok(verified(value, token, testOwner, ts))
  for (const [data, owner, at] of [
    [value, '0000', ts],
    [value, testOwner, ts + 3601],
    [value, testOwner, ts - 31],
    [value + '&user=x', testOwner, ts],
    ['', testOwner, ts],
  ])
    assert.equal(verified(data, token, owner, at), false)
})
test('транспорт Telegram: личные сообщения, голос, повторная доставка, /quick и изоляция чужого чата', async () => {
  const store = blank(),
    payloads = []
  const send = async (url, opt) => {
    if (url.includes('/file/')) return new Response('recording')
    payloads.push(JSON.parse(opt.body))
    return Response.json({ ok: true, result: { file_path: 'path.ogg' } })
  }
  const url = 'https://example.org'
  const bot = telegram({
    token,
    owner: testOwner,
    url,
    store,
    now,
    send,
    voice: async (bytes) => (bytes.toString() === 'recording' ? 'Идея из голоса' : ''),
  })
  const m = {
    chat: { id: +testOwner, type: 'private' },
    from: { id: +testOwner },
    text: 'Заметка: пример',
  }
  const handle = (id, extra) => bot.handle({ update_id: id, message: { ...m, ...extra } })
  await handle(1, { chat: { type: 'group', id: +testOwner } })
  await handle(2, { from: { id: 0 } })
  assert.equal(store.state().inbox.length, 0)
  assert.equal(payloads.length, 0)
  await handle(3)
  await handle(3)
  assert.equal(store.state().inbox.length, 1)
  assert.equal(payloads[0].reply_markup.inline_keyboard[0][0].web_app.url, url)
  await handle(4, { voice: { duration: 10, file_id: 'file' } })
  assert.equal(store.state().inbox[0].text, 'Идея из голоса')
  await handle(5, { text: '/quick' })
  assert.match(payloads.at(-1).text, /короткого дела/)
  assert.equal(store.offset(), 6)
  const id = store.state().inbox[1].id
  store.change({ ...saveNote, inbox: id }, 2)
  assert.equal(store.state().inbox.length, 1)
  assert.throws(() => store.change({ ...saveNote, inbox: id }, 3), /уже разобрано/)
  store.close()
})
test('Qwen: схема, ограниченный повтор, отбрасывание некорректных полей', async () => {
  assert.throws(() => readResult('{"kind":"plan","title":"А","tasks":[{"min":0}]}'))
  let attempts = 0
  const send = async (url, opt) => {
    attempts++
    const body = JSON.parse(opt.body)
    assert.equal(body.messages[1].content, 'Текст')
    assert.ok(url.startsWith('http://127.0.0.1:'))
    assert.deepEqual(body.format.required, ['kind', 'title', 'tasks'])
    const data = {
      kind: 'plan',
      title: 'Книга',
      tasks: [{ title: 'Обложка', min: 20, start: '2027-01-01T10:00' }],
    }
    return Response.json({ message: { content: attempts === 1 ? 'не JSON' : JSON.stringify(data) } })
  }
  const result = await extract('Текст', send)
  assert.equal(attempts, 2)
  assert.deepEqual(result.tasks, [{ title: 'Обложка', min: 20 }])
  await assert.rejects(
    extract('Текст', async () => {
      throw Error('fail')
    }),
    /Qwen/,
  )
})
