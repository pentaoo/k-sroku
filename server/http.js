import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { verified } from './telegram.js'
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
  woff2: 'font/woff2',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain',
}
const assets = new Map()
export function loadAssets() {
  for (const file of [
    'index.html',
    'app.js',
    'style.css',
    'ru.woff2',
    'latin.woff2',
    'logo.svg',
    'flight.svg',
    'mobile.svg',
    'app.webmanifest',
    'icon-192.png',
    'icon-512.png',
    'maskable.png',
    'licenses.txt',
  ]) {
    let raw = readFileSync(new URL('../docs/' + file, import.meta.url))
    if (file === 'index.html')
      raw = Buffer.from(raw.toString().replace('data-mode="device"', 'data-mode="server"'))
    const type = types[file.split('.').pop()]
    const etag = '"' + createHash('sha256').update(raw).digest('hex').slice(0, 24) + '"'
    assets.set('/' + file, { raw, type, etag, gzip: /png|woff2/.test(type) ? null : gzipSync(raw) })
  }
}
loadAssets()
function fail(code, message) {
  throw Object.assign(Error(message), { status: code })
}
async function body(req, limit) {
  const chunks = []
  let n = 0
  for await (const chunk of req) {
    n += chunk.length
    if (n > limit) fail(413, 'Слишком большой запрос.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
function parse(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    fail(400, 'Неверный формат запроса.')
  }
}
function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}
export function listener({ store, info, extract, transcribe, mini }) {
  let busy = false
  const server = createServer(async (req, res) => {
    try {
      const port = server.address().port
      const allowed = mini ? [new URL(mini.url).host] : ['127.0.0.1:' + port, 'localhost:' + port]
      const host = req.headers.host
      if (!allowed.includes(host)) fail(403, 'Неверный адрес.')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors " +
          (mini ? 'https://web.telegram.org https://*.telegram.org' : "'none'"),
      )
      const path = req.url.split('?')[0]
      if (path.startsWith('/api/')) {
        if (
          req.method !== 'POST' ||
          req.headers['x-ks'] !== '1' ||
          req.headers.origin !== (mini ? 'https://' : 'http://') + host
        )
          fail(403, 'Нужно открыть приложение с исходного адреса.')
        if (mini && !verified(req.headers['x-telegram'], mini.token, mini.owner))
          fail(401, 'Откройте мини-приложение заново из личного чата с ботом.')
        const audio = path === '/api/voice'
        if (req.headers['content-type'] !== (audio ? 'application/octet-stream' : 'application/json'))
          fail(415, 'Неверный тип данных.')
        const data = await body(
          req,
          audio ? 6 * 1024 ** 2 : path === '/api/change' ? 7 * 1024 ** 2 : 30000,
        )
        const value = audio ? data : parse(data)
        if (path === '/api/state') {
          const state = store.state()
          return json(res, 200, state.rev === value.rev ? { unchanged: true, info } : { state, info })
        }
        if (path === '/api/change') {
          try {
            return json(res, 200, { state: store.change(value.cmd, value.rev), info })
          } catch (e) {
            if (e.code || e instanceof TypeError)
              fail(400, 'Проверьте данные и свободное место на диске.')
            throw e
          }
        }
        if (audio || path === '/api/extract') {
          if (busy) fail(429, 'Идёт обработка. Повторите чуть позже.')
          if (audio ? !info.voice : !info.ai) fail(503, 'Локальная модель отключена.')
          busy = true
          try {
            return json(res, 200, audio ? { text: await transcribe(data) } : await extract(value.text))
          } finally {
            busy = false
          }
        }
        fail(404, 'Метод не найден.')
      }
      const item = assets.get(path === '/' ? '/index.html' : path)
      if (!item || !['GET', 'HEAD'].includes(req.method)) fail(404, 'Страница не найдена.')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('ETag', item.etag)
      res.setHeader('Vary', 'Accept-Encoding')
      if (req.headers['if-none-match'] === item.etag) {
        res.writeHead(304)
        return res.end()
      }
      const gzip = item.gzip && req.headers['accept-encoding']?.includes('gzip')
      if (gzip) res.setHeader('Content-Encoding', 'gzip')
      const data = gzip ? item.gzip : item.raw
      res.writeHead(200, { 'Content-Type': item.type, 'Content-Length': data.length })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (e) {
      if (!res.headersSent)
        json(res, e.status || 400, { error: e.code ? 'Ошибка чтения. Повторите попытку.' : e.message })
    }
  })
  server.requestTimeout = 30000
  server.headersTimeout = 10000
  return server
}
