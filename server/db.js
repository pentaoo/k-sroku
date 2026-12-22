import { DatabaseSync } from 'node:sqlite'
import { empty, examples, transition, validate } from '../web/model.js'
import { day } from '../web/time.js'
export function database(path, now, seed = true) {
  const db = new DatabaseSync(path)
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS planner (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS telegram (id INTEGER PRIMARY KEY CHECK(id=1), offset INTEGER NOT NULL); INSERT OR IGNORE INTO telegram VALUES (1,0);',
  )
  db.prepare('INSERT OR IGNORE INTO planner VALUES (1,?)').run(
    JSON.stringify(seed ? examples(day(now())) : empty()),
  )
  const get = db.prepare('SELECT data FROM planner WHERE id=1')
  const put = db.prepare('UPDATE planner SET data=? WHERE id=1')
  const state = () => JSON.parse(get.get().data)
  const offset = () => db.prepare('SELECT offset FROM telegram').get().offset
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return {
    state,
    offset,
    close: () => db.close(),
    change: (cmd, rev) =>
      atomic(() => {
        const old = state()
        if (old.rev !== rev)
          throw Object.assign(Error('В другой вкладке уже есть изменения. Обновите данные.'), {
            status: 409,
          })
        const next = transition(old, cmd, now())
        put.run(JSON.stringify(next))
        return next
      }),
    ingest: (updateId, item) =>
      atomic(() => {
        if (offset() > updateId) return false
        if (item) {
          const s = state()
          s.inbox.unshift(item)
          s.rev++
          put.run(JSON.stringify(validate(s)))
        }
        db.prepare('UPDATE telegram SET offset=? WHERE id=1').run(updateId + 1)
        return true
      }),
  }
}
