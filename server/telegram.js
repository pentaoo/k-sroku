import { createHmac, timingSafeEqual } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { allTasks, quick } from '../web/model.js'
import { day, hm, duration, uid } from '../web/time.js'

// Only the signed, short-lived Mini App launch is accepted on the public listener.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export function verified(raw, token, owner, now = Math.floor(Date.now() / 1000)) {
  if (!raw || !token || !owner || raw.length > 12000) return false
  try {
    const q = new URLSearchParams(raw)
    if (new Set(q.keys()).size !== q.size) return false
    const hash = q.get('hash')
    const ts = Number(q.get('auth_date'))
    if (!/^[a-f\d]{64}$/.test(hash) || !Number.isInteger(ts) || ts > now + 30 || now - ts > 3600)
      return false
    q.delete('hash')
    const check = [...q]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => k + '=' + v)
      .join('\n')
    const secret = Buffer.isBuffer(token)
      ? token
      : createHmac('sha256', 'WebAppData').update(token).digest()
    const expected = createHmac('sha256', secret).update(check).digest()
    return (
      timingSafeEqual(expected, Buffer.from(hash, 'hex')) &&
      String(JSON.parse(q.get('user')).id) === owner
    )
  } catch {
    return false
  }
}
export function telegram({ token, owner, url, store, now, voice, send = fetch }) {
  const call = async (name, data) => {
    const result = await send('https://api.telegram.org/bot' + token + '/' + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(35000),
    })
    const payload = await result.json()
    if (!payload.ok)
      throw Object.assign(Error('Telegram недоступен.'), {
        wait: payload.parameters?.retry_after,
        code: payload.error_code,
      })
    return payload.result
  }
  async function handle(update) {
    const num = update.update_id
    if (store.offset() > num) return
    const m = update.message
    if (
      !m ||
      m.chat?.type !== 'private' ||
      String(m.from?.id) !== owner ||
      String(m.chat.id) !== owner
    ) {
      store.ingest(num)
      return
    }
    let reply = '',
      item,
      text = (m.text || m.caption || '').trim()
    if (m.voice) {
      try {
        if (!voice || m.voice.duration > 60 || m.voice.file_size > 6 * 1024 ** 2) throw Error()
        const file = await call('getFile', { file_id: m.voice.file_id })
        if (file.file_size > 6 * 1024 ** 2) throw Error()
        const r = await send('https://api.telegram.org/file/bot' + token + '/' + file.file_path, {
          signal: AbortSignal.timeout(15000),
        })
        if (!r.ok) throw Error()
        text = await voice(Buffer.from(await r.arrayBuffer()))
      } catch {
        reply = 'Не удалось распознать голос. Нужен Whisper и запись до минуты. Можно прислать текст.'
      }
    }
    if (!reply) {
      if (text === '/today') {
        const tasks = allTasks(store.state()).filter((t) => day(t.start) === day(now()) && !t.done)
        reply =
          tasks
            .map((t) => hm(t.start) + ' · ' + t.title + ' (' + duration(t.min) + ')')
            .join('\n')
            .slice(0, 3800) || 'На сегодня дел нет.'
      } else if (text === '/quick') {
        const t = quick(store.state(), now())
        reply = t ? t.title + ' · ' + duration(t.min) : 'Сейчас нет подходящего короткого дела.'
      } else if (!text || text.startsWith('/start') || text === '/help') {
        reply =
          'Перешлите задание, идею или уточнение срока. Проверьте черновик во входящих перед сохранением.\n/today — дела на сегодня\n/quick — что успеть за 15 минут'
      } else if (text.length > 6000) reply = 'Разделите текст на сообщения до 6000 символов.'
      else if (store.state().inbox.length >= 50)
        reply = 'Во входящих уже 50 сообщений. Разберите их, затем пришлите задание ещё раз.'
      else {
        item = { id: uid(), text, at: now() }
        reply = 'Черновик во входящих. Проверьте срок и длительность в «К сроку».'
      }
    }
    if (!store.ingest(num, item)) return
    const markup = url
      ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть «К сроку»', web_app: { url } }]] } }
      : {}
    await call('sendMessage', { chat_id: owner, text: reply, ...markup })
  }
  async function poll(signal) {
    let delay = 1000
    while (!signal.aborted) {
      try {
        const items = await call('getUpdates', {
          offset: store.offset(),
          timeout: 25,
          limit: 10,
          allowed_updates: ['message'],
        })
        for (const item of items) {
          if (!signal.aborted) await handle(item)
        }
        delay = 1000
      } catch (e) {
        if ([401, 404, 409].includes(e.code)) {
          console.warn('Telegram отключён. Проверьте токен и другие процессы, получающие обновления.')
          return
        }
        console.warn('Telegram временно недоступен. Повторим попытку.')
        await pause(Math.max(delay, (e.wait || 0) * 1000), null, { signal }).catch(() => {})
        delay = Math.min(60000, delay * 2)
      }
    }
  }
  return { handle, poll }
}
