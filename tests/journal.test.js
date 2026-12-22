import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { database } from '../server/db.js'
import { journal } from '../server/journal.js'

test('Private forwards, pending voice, duplicates and restart of an existing bot', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ks-journal-'))
  const path = join(folder, 'messages.sqlite')
  const db = new DatabaseSync(path)
  db.exec(
    'CREATE TABLE conversation_inputs(id INTEGER PRIMARY KEY, owner INTEGER, channel TEXT, raw_payload TEXT, kind TEXT, transcript TEXT, status TEXT, created REAL)',
  )
  const owner = 321
  const forward = {
    chat: { id: owner, type: 'private' },
    from: { id: owner },
    forward_origin: { type: 'hidden_user' },
    text: 'Доделать макет завтра',
  }
  const post = (message, actor = owner, kind = 'text') =>
    db
      .prepare('INSERT INTO conversation_inputs VALUES (NULL,?,?,?,?,NULL,?,?)')
      .run(actor, 'telegram', JSON.stringify({ message }), kind, 'received', Date.now() / 1000)
      .lastInsertRowid
  const connect = () => {
    const plans = database(join(folder, 'plan.sqlite'), () => '2026-12-22T12:00', false)
    plans.attach(journal(path, String(owner), 'UTC'))
    return plans
  }
  post(forward)
  let plans = connect()
  try {
    post({ ...forward, forward_origin: undefined })
    post({ ...forward, chat: { id: owner, type: 'group' } })
    post({ ...forward, chat: { id: 999, type: 'private' } })
    post({ ...forward, from: { id: 999 } })
    post({ ...forward, from: { id: owner, is_bot: true } })
    post({ ...forward, sender_chat: { id: owner } })
    post(forward, 999)
    post({ ...forward, text: undefined })
    assert.deepEqual(plans.state().inbox, [])
    const id = post({ ...forward, text: undefined }, owner, 'voice')
    post(forward)
    post({
      ...forward,
      text: undefined,
      caption: 'Подпись',
      forward_origin: undefined,
      forward_date: 123,
    })
    let state = plans.state()
    assert.deepEqual(
      state.inbox.map((m) => m.text),
      ['Подпись', forward.text],
    )
    assert.deepEqual(Object.keys(state.inbox[1]).sort(), ['at', 'id', 'text'])
    plans.change({ type: 'remove', list: 'inbox', id: state.inbox[0].id }, state.rev)
    plans.close()
    plans = connect()
    db.prepare('UPDATE conversation_inputs SET transcript=? WHERE id=?').run('Голос', id)
    assert.deepEqual(
      plans.state().inbox.map((m) => m.text),
      ['Голос', forward.text],
    )
    assert.equal(plans.state().inbox.length, 2)
    for (let i = 0; i < 49; i++) post({ ...forward, text: 'Шаг ' + i })
    const full = plans.state()
    assert.equal(full.inbox.length, 50)
    assert.equal(full.inbox[0].text, 'Шаг 47')
    plans.change({ type: 'remove', list: 'inbox', id: full.inbox[0].id }, full.rev)
    assert.equal(plans.state().inbox[0].text, 'Шаг 48')
  } finally {
    plans.close()
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
