import { remote, info, request } from './storage.js'
import { button } from './view.js'

let session
function cancel() {
  const active = session
  session = null
  if (!active) return
  clearTimeout(active.timer)
  active.recognition?.abort()
  active.stream?.getTracks().forEach((t) => t.stop())
  active.ctrl.abort()
}
function start(show, receive, fail) {
  cancel()
  const local = remote && info.voice && navigator.mediaDevices && window.MediaRecorder
  const browser = window.SpeechRecognition || window.webkitSpeechRecognition
  session = { receive, fail, local, browser, ctrl: new AbortController() }
  show(
    'Записать голосом',
    `<div id="sound"><p>${local ? 'Звук обработает Whisper на вашем компьютере.' : browser ? 'Диктовку выполняет браузер. Он может передать звук своему сервису распознавания.' : 'Этот браузер не поддерживает распознавание речи. Используйте диктовку клавиатуры в поле сообщения или подключите Whisper.'} Перед сохранением можно исправить текст.</p>
    ${local || browser ? button('record', 'mic', 'Начать запись', 'primary') : button('add', 'pencil', 'Написать', 'primary')}</div>`,
  )
}
function stop() {
  const a = session
  if (!a) return
  clearTimeout(a.timer)
  if (a.recorder?.state === 'recording') a.recorder.stop()
  a.recognition?.stop()
  const el = document.querySelector('#sound')
  if (el) el.textContent = 'Распознаём речь…'
}
async function record() {
  const a = session
  if (!a) return
  const sound = document.querySelector('#sound')
  const error = (msg) => {
    if (session !== a) return
    cancel()
    a.fail(new Error(msg))
    sound.innerHTML = button('voice', 'mic', 'Попробовать снова', 'secondary')
  }
  const done = (text) => {
    if (session !== a) return
    if (!text?.trim()) return error('Не удалось расслышать. Повторите или введите текст.')
    cancel()
    a.receive(text)
  }
  sound.textContent = 'Разрешите доступ к микрофону…'
  try {
    if (a.local) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (a !== session) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      a.stream = stream
      const rec = (a.recorder = new MediaRecorder(stream))
      const parts = []
      rec.ondataavailable = (e) => parts.push(e.data)
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        if (a !== session) return
        try {
          const data = await request(
            'voice',
            new Blob(parts),
            AbortSignal.any([a.ctrl.signal, AbortSignal.timeout(90000)]),
          )
          done(data.text)
        } catch (e) {
          error(e.message)
        }
      }
      rec.start()
    } else {
      const speech = (a.recognition = new a.browser())
      speech.lang = 'ru-RU'
      speech.continuous = true
      let text = ''
      speech.onresult = (e) => {
        text = Array.from(e.results, (r) => r[0].transcript).join(' ')
      }
      speech.onend = () => done(text)
      speech.onerror = () => error('Диктовка недоступна. Проверьте подключение и разрешение микрофона.')
      speech.start()
    }
    sound.innerHTML =
      '<p class="live">Идёт запись · до 60 секунд</p>' +
      button('finishVoice', 'square', 'Готово', 'primary')
    a.timer = setTimeout(stop, 60000)
  } catch {
    error('Проверьте разрешение на доступ к микрофону.')
  }
}
export const voice = { cancel, start, record, stop }
