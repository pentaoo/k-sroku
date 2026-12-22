import { examples, transition, validate } from './model.js'
import { day, local } from './time.js'

export const mode = document.documentElement.dataset.mode
export const remote = mode === 'server'
const portable = location.protocol === 'file:'
const dbName = 'k-sroku-v1'
const launch = new URLSearchParams(location.hash.slice(1))
const init = launch.get('tgWebAppData') || ''
let db
export let info = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone }
export const now = () => local(info.zone)
export async function request(path, data, signal) {
  const resp = await fetch('./api/' + path, {
    method: 'POST',
    body: data instanceof Blob ? data : JSON.stringify(data || {}),
    headers: {
      'Content-Type': data instanceof Blob ? 'application/octet-stream' : 'application/json',
      'X-KS': '1',
      ...(init ? { 'X-Telegram': init } : {}),
    },
    cache: 'no-store',
    signal: signal || AbortSignal.timeout(65000),
  })
  const json = await resp.json()
  if (!resp.ok)
    throw Object.assign(new Error(json.error || 'Обновите страницу и повторите.'), {
      status: resp.status,
    })
  return json
}
async function openDB() {
  if (db) return db
  return new Promise((resolve, reject) => {
    const job = indexedDB.open(dbName, 1)
    job.onupgradeneeded = () => job.result.createObjectStore('planner')
    job.onerror = () => reject(new Error('Хранилище недоступно. Разрешите сайту сохранять данные.'))
    job.onsuccess = () => {
      db = job.result
      resolve(db)
    }
  })
}
function writeLocal(current, cmd, rev) {
  if (!current) return examples(day(now()))
  if (!cmd) return current
  if (current.rev !== rev)
    throw Object.assign(new Error('В другой вкладке уже есть изменения. Откройте свежий план.'), {
      status: 409,
    })
  return transition(current, cmd, now())
}
async function access(cmd, rev) {
  if (remote) {
    const result = await request(cmd ? 'change' : 'state', { cmd, rev })
    info = result.info
    return result.unchanged ? null : validate(result.state)
  }
  if (portable) {
    const state = writeLocal(JSON.parse(localStorage.getItem(dbName)), cmd, rev)
    localStorage.setItem(dbName, JSON.stringify(state))
    return validate(state)
  }
  const handle = await openDB()
  return new Promise((resolve, reject) => {
    const tx = handle.transaction('planner', 'readwrite')
    const bucket = tx.objectStore('planner')
    const read = bucket.get('main')
    let state
    read.onsuccess = () => {
      try {
        state = writeLocal(read.result, cmd, rev)
        if (cmd || !read.result) bucket.put(state, 'main')
      } catch (e) {
        reject(e)
        tx.abort()
      }
    }
    tx.oncomplete = () => resolve(state)
    tx.onabort = () => reject(new Error('Не удалось сохранить. Проверьте свободное место.'))
  })
}
export const load = (rev) => access(null, rev)
export const submit = (cmd, rev) => access(cmd, rev)
