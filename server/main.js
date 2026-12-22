import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { database } from './db.js'
import { listener } from './http.js'
import { telegram } from './telegram.js'
import { local } from '../web/time.js'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
process.umask(0o077)
if (existsSync('.env')) process.loadEnvFile('.env')
const { extract, transcribe, canSpeak, hasModel } = await import('./local.js')
const env = process.env
const port = Number(env.PORT || 8917)
const path = env.KS_DB || join(homedir(), '.k-sroku', 'planner.sqlite')
if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
const zone = env.KS_ZONE || Intl.DateTimeFormat().resolvedOptions().timeZone
const now = () => local(zone)
const token = env.TELEGRAM_BOT_TOKEN,
  owner = env.TELEGRAM_OWNER_ID,
  url = env.MINI_APP_URL
if ((owner || token || url) && (!/^\d{4,20}$/.test(owner) || !token))
  throw Error('Укажите токен отдельного бота и числовой Telegram ID владельца в .env.')
if (url && (!url.startsWith('https://') || new URL(url).origin !== url.replace(/\/$/, '')))
  throw Error('Нужен адрес https:// без пути и параметров.')
const store = database(path, now)
const info = { zone, ai: false, voice: canSpeak(), telegram: !!token }
const options = { store, info, extract, transcribe }
const stop = new AbortController()
const servers = []
function serve(onPort, mini) {
  const app = listener({ ...options, mini })
  servers.push(app)
  app.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? 'Порт ' + onPort + ' занят. Закройте другой экземпляр или поменяйте порт в .env.'
        : 'Не удалось открыть порт.',
    )
    process.exit(1)
  })
  app.listen(onPort, '127.0.0.1', () => {
    if (mini) return
    const address = 'http://127.0.0.1:' + app.address().port + '/'
    console.log('К сроку · ' + address + ' · Для остановки нажмите Ctrl+C.')
    if (process.argv.includes('--open')) {
      const [cmd, ...args] =
        process.platform === 'darwin'
          ? ['open']
          : process.platform === 'win32'
            ? ['cmd', '/c', 'start', '']
            : ['xdg-open']
      spawn(cmd, [...args, address], { stdio: 'ignore' }).on('error', () =>
        console.log('Откройте адрес в браузере.'),
      )
    }
    if (token)
      telegram({ token, owner, url, store, now, voice: info.voice ? transcribe : null }).poll(
        stop.signal,
      )
  })
}
info.ai = await hasModel()
serve(port)
if (url) serve(Number(env.MINI_PORT || 8918), { url, token, owner })
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    stop.abort()
    for (const server of servers) server.close()
    store.close()
    process.exit(0)
  })
