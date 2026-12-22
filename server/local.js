import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { schema, instruction } from './prompt.js'
const run = promisify(execFile)
export const model = process.env.OLLAMA_MODEL || 'qwen3:latest'
export const whisper = process.env.WHISPER_MODEL || 'small'
export const canSpeak = () =>
  /^[a-z0-9.-]+$/i.test(whisper) &&
  existsSync(join(homedir(), '.cache', 'whisper', whisper + '.pt')) &&
  ['ffmpeg', 'whisper'].every((bin) =>
    process.env.PATH.split(':').some((dir) => existsSync(join(dir, bin))),
  )
const endpoint = 'http://127.0.0.1:11434/api/'
export async function hasModel() {
  try {
    const resp = await fetch(endpoint + 'tags', { signal: AbortSignal.timeout(900) })
    return (await resp.json()).models.some((m) => m.name === model || m.name === model + ':latest')
  } catch {
    return false
  }
}
export function readResult(raw) {
  const data = JSON.parse(raw)
  if (
    !['note', 'idea', 'plan'].includes(data.kind) ||
    typeof data.title !== 'string' ||
    data.title.length > 90 ||
    !Array.isArray(data.tasks) ||
    data.tasks.length > 30 ||
    (data.kind === 'plan' && (!data.tasks.length || !data.title.trim()))
  )
    throw Error('Неполный ответ')
  const tasks = data.tasks.map((t) => {
    if (
      typeof t.title !== 'string' ||
      t.title.length > 200 ||
      !t.title.trim() ||
      !Number.isInteger(t.min) ||
      t.min < 1 ||
      t.min > 720
    )
      throw Error('Неверное дело')
    return { title: t.title.trim(), min: t.min }
  })
  return { kind: data.kind, title: data.title.trim(), tasks }
}
export async function extract(text, send = fetch) {
  if (typeof text !== 'string' || !text.trim() || text.length > 6000)
    throw Error('Проверьте сообщение. Максимум 6000 символов.')
  const controller = AbortSignal.timeout(56000)
  for (let i = 0; i < 2; i++) {
    try {
      const messages = [
        {
          role: 'system',
          content:
            instruction +
            (i ? ' Проверь, что все поля заполнены, а длительности заданы целыми числами.' : ''),
        },
        { role: 'user', content: text },
      ]
      const response = await send(endpoint + 'chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          think: false,
          stream: false,
          format: schema,
          options: { temperature: 0, num_predict: 1300, num_ctx: 6144 },
        }),
        signal: controller,
      })
      if (!response.ok) throw Error()
      return readResult((await response.json()).message.content)
    } catch {
      if (controller.aborted) break
    }
  }
  throw Error('Qwen не ответила. Используйте обычный разбор.')
}

export async function transcribe(bytes) {
  if (!bytes?.length || bytes.length > 6 * 1024 ** 2 || !canSpeak())
    throw Error('Для записи нужен Whisper с локальной моделью и ffmpeg.')
  const dir = await mkdtemp(join(tmpdir(), 'k-sroku-'))
  try {
    const wav = join(dir, 'voice.wav')
    const job = run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'pipe',
        '-format_whitelist',
        'ogg,matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,wav,mp3',
        '-i',
        'pipe:0',
        '-vn',
        '-t',
        '61',
        '-ar',
        '16000',
        '-ac',
        '1',
        wav,
      ],
      { timeout: 12000 },
    )
    job.child.stdin.on('error', () => {})
    job.child.stdin.end(bytes)
    await job
    await run(
      'whisper',
      [
        wav,
        '--model',
        whisper,
        '--language',
        'ru',
        '--device',
        'cpu',
        '--fp16',
        'False',
        '--threads',
        '5',
        '--beam_size',
        '1',
        '--best_of',
        '1',
        '--output_format',
        'txt',
        '--output_dir',
        dir,
        '--verbose',
        'False',
      ],
      { timeout: 72000 },
    )
    const text = (await readFile(join(dir, 'voice.txt'), 'utf8')).trim()
    if (!text) throw Error()
    return text.slice(0, 6000)
  } catch {
    throw Error('Не удалось разобрать звук. Запишите короткое сообщение ещё раз.')
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
}
