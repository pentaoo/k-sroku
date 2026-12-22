import { DatabaseSync } from 'node:sqlite'
import { local } from '../web/time.js'

// The existing bot remains the only Telegram consumer. Read the owner's new
// private forwards only. Never copy the envelope, its sender or file IDs.
export function journal(path, owner, zone) {
  if (!/^\d+$/.test(owner) || !Number.isSafeInteger(+owner) || +owner <= 0)
    throw Error('Нужен Telegram ID владельца Харнеса.')
  const source = new DatabaseSync(path, { readOnly: true })
  source.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1200')
  const latest = source.prepare('SELECT coalesce(max(id),0) AS id FROM conversation_inputs')
  const rows = source.prepare(`
    SELECT id, kind, status, created, coalesce(
      nullif(json_extract(raw_payload, '$.message.text'), ''),
      nullif(json_extract(raw_payload, '$.message.caption'), ''),
      CASE WHEN kind='voice' THEN transcript END
    ) AS text
    FROM conversation_inputs
    WHERE ((id > ? AND id <= ?) OR id IN (SELECT value FROM json_each(?)))
      AND channel='telegram' AND owner=? AND json_valid(raw_payload)
      AND json_extract(raw_payload, '$.message.chat.type')='private'
      AND json_extract(raw_payload, '$.message.chat.id')=owner
      AND json_extract(raw_payload, '$.message.from.id')=owner
      AND NOT coalesce(json_extract(raw_payload, '$.message.from.is_bot'),0)
      AND json_extract(raw_payload, '$.message.sender_chat') IS NULL
      AND (json_extract(raw_payload,'$.message.forward_origin') IS NOT NULL
        OR json_extract(raw_payload,'$.message.forward_date') IS NOT NULL
        OR json_extract(raw_payload,'$.message.forward_from') IS NOT NULL
        OR json_extract(raw_payload,'$.message.forward_from_chat') IS NOT NULL
        OR json_extract(raw_payload,'$.message.forward_sender_name') IS NOT NULL)
    ORDER BY id LIMIT 100`)
  return {
    latest: () => latest.get().id,
    close: () => source.close(),
    read(cursor, room) {
      const end = latest.get().id
      if (!room || (end <= cursor.last && !cursor.wait.length)) return
      const batch = rows.all(cursor.last, end, JSON.stringify(cursor.wait), +owner)
      const items = []
      const wait = new Set(cursor.wait)
      let last = cursor.last
      for (const row of batch) {
        if (items.length === room) break
        last = Math.max(last, row.id)
        wait.delete(row.id)
        const text = row.text?.trim()
        if (text) {
          const at = local(zone, new Date(row.created * 1000))
          items.push({ id: 'forward-' + row.id, text: text.slice(0, 6000), at })
        } else if (
          row.kind === 'voice' &&
          row.status !== 'failed' &&
          Date.now() / 1000 - row.created < 86400
        ) {
          wait.add(row.id)
        }
      }
      if (batch.length < 100 && items.length < room) last = Math.max(last, end)
      return { items, last, wait: [...wait] }
    },
  }
}
