import { day, pad, shift, validDay, validTime, weekDay, uid } from './time.js'

const days = ['понедельник', 'вторник', 'сред', 'четверг', 'пятниц', 'суббот', 'воскресен']
const months = [
  'январ',
  'феврал',
  'март',
  'апрел',
  'ма[яй]',
  'июн',
  'июл',
  'август',
  'сентябр',
  'октябр',
  'ноябр',
  'декабр',
]
const rel = 'сегодня|завтра|послезавтра|(?:' + days.join('|') + ')[а-яё]*'
const full = '\\d{1,2}\\s+(?:' + months.join('|') + ')[а-яё]*(?:\\s+20\\d{2})?'
const dateRx = new RegExp(
  '(?<![а-яё0-9])(?:20\\d\\d-\\d\\d-\\d\\d|\\d{1,2}[./]\\d{1,2}(?:[./](?:20)?\\d\\d)?|' +
    full +
    '|' +
    rel +
    ')(?![а-яё0-9])',
  'giu',
)
const timeRx =
  /(?:^|\s)(?:(?:до|к|в|на)\s+)?(\d{1,2}):(\d\d)(?!\d)|(?:^|\s)(?:до|к|в|на)\s+(\d{1,2})(?![\d.:/])(?:\s+час[а-яё]*)?(?=\s*[!.,;]?(?:\s|$))/iu
const estimate =
  /(?:^|\s|\()(?:за\s+)?(?:(\d{1,2})\s*(?:ч(?:ас(?:а|ов)?)?\.?)\s*)?(?:(\d{1,3})\s*(?:мин(?:ут[ауы]?)?|м)\.?)\s*\)?(?![а-яё])|(?:^|\s|\()(?:за\s+)?(\d{1,2})\s*ч(?:ас(?:а|ов)?)?\.?\s*\)?(?![а-яё])/iu
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim()
const clean = (s) => s.replace(/^[\s•*–—\-:.,;]+|[\s,;.:!–—\-]+$/g, '').trim()
const withoutBullet = (s) => s.replace(/^\s*(?:(?:[-–—•*+]|\d{1,2}[.)])\s*|\[[ xх]?\]\s*)/iu, '')
const prefix =
  /^(?:(?:идея|заметка|мысль|дело|задача|встреча|событие|напомни(?:ть)?|запиши|нужно|надо|надо бы|пожалуйста)\s*[:—–,-]?\s+)+/iu
function parseDate(token, today) {
  const t = token.toLowerCase()
  if (t === 'сегодня') return today
  if (t === 'завтра') return shift(today, 1)
  if (t === 'послезавтра') return shift(today, 2)
  const wd = days.findIndex((d) => t.startsWith(d))
  if (wd >= 0) return shift(today, (wd - weekDay(today) + 7) % 7)
  if (t.includes('-')) return t
  const [d, m, y] = t.split(/[./\s]+/)
  const mo = +m || months.findIndex((p) => new RegExp('^' + p).test(m)) + 1
  let year = y ? Number(y.length === 2 ? '20' + y : y) : Number(today.slice(0, 4))
  const tail = '-' + pad(mo) + '-' + pad(+d)
  if (!y && year + tail < today) year++
  return year + tail
}
export function extractDeadline(text, today) {
  const dates = [...text.matchAll(dateRx)]
  const unique = new Set(dates.map((x) => parseDate(x[0], today)))
  const date = unique.size ? [...unique].at(-1) : null
  const tm = text.replace(dateRx, ' ').match(timeRx)
  const time = tm ? pad(+(tm[1] || tm[3])) + ':' + (tm[2] || '00') : null
  let warning = ''
  if (unique.size > 1 || new Set(text.match(/\d{1,2}:\d{2}/g)).size > 1)
    warning = 'В тексте несколько сроков. Проверьте общий срок или создайте отдельные планы.'
  if ((date && !validDay(date)) || (time && !validTime(time)))
    warning = 'Дата или время не распознаны. Укажите их вручную.'
  return { date: validDay(date) ? date : null, time: validTime(time) ? time : null, warning }
}
export function matchProject(text, projects) {
  const str = ' ' + normalize(text) + ' '
  const found = projects.filter((p) => str.includes(' ' + normalize(p.title) + ' '))
  return found.length === 1 ? found[0] : null
}
export function parseInput(input, now, projects = [], end = '21:00') {
  const source = input.trim()
  const today = day(now)
  const { date, time, warning } = extractDeadline(source, today)
  let kind = 'plan'
  if (/^(идея|мысль|запиши идею)(?![а-яё])/iu.test(source)) kind = 'idea'
  if (/^(заметка|запиши заметку)(?![а-яё])/iu.test(source)) kind = 'note'
  if (/^(встреча|занято|событие|пара|созвон)(?![а-яё])/iu.test(source) && time) kind = 'block'
  const found = matchProject(source, projects)
  const transfer =
    /(перен[ое]с|перен[её]с|новый срок|срок измен|теперь|сда[её]м|состав тот же|новый дедлайн|сдвину|раньше срока|продлили|перепланир)/iu.test(
      source,
    )
  const short = normalize(source.replace(dateRx, ' ').replace(timeRx, ' '))
  const justName = found && short === normalize(found.title)
  const isUpdate = kind === 'plan' && (date || time) && (transfer || justName)
  const fallback = shift(today, 1)
  const due = (date || (isUpdate && found ? day(found.due) : fallback)) + 'T' + (time || end)
  let lines = source
    .split(/\r?\n|;+/)
    .map((s) => s.trim())
    .filter(Boolean)
  let title = ''
  const inline = lines[0]?.match(/^([^:\d\n]{1,70}):\s+(.+)$/u)
  if (
    inline &&
    !/^(идея|заметка|дело|встреча|событие|срок|сдача|дедлайн|проект|задание|сдать|к пятнице)$/iu.test(
      inline[1],
    ) &&
    lines.length === 1
  ) {
    title = inline[1].trim()
    lines[0] = inline[2]
  }
  if (
    lines.length > 1 &&
    (/^(?:проект|задание)\s*[:«]/iu.test(lines[0]) ||
      (lines[0].endsWith(':') && !extractDeadline(lines[0], today).date))
  ) {
    title = clean(
      lines
        .shift()
        .replace(/^(?:проект|задание)\s*[:«]/iu, '')
        .replace(/»$/, ''),
    )
  }
  dateRx.lastIndex = 0
  const tasks = []
  for (let line of lines) {
    const raw = withoutBullet(line)
    if (
      lines.length > 1 &&
      /^(?:это вс[её]|вс[её] (?:надо|нужно|сдать|сда[её]м|к |до )|(?:общий )?(?:срок|сдача|дедлайн|сдать|сда[её]м|готово|успеть)(?![а-яё]))/iu.test(
        raw,
      ) &&
      extractDeadline(raw, today).date
    )
      continue
    let value = raw.replace(dateRx, ' ').replace(timeRx, ' ').replace(prefix, '')
    value = clean(value).replace(
      /(?:^|\s)(?:(?:сдать|срок|дедлайн|сдача|вс[её])[\s:—-]*)?(?:к|до|на|в|ко)?\s*$/iu,
      '',
    )
    value = clean(value.replace(/^(?:к|до|на|в|ко)\s+/iu, ''))
    if (!value) continue
    if (kind === 'block') value = clean(raw.replace(dateRx, ' ').replace(timeRx, ' '))
    for (let item of value.split(
      /,\s+(?=[а-яёa-z])|\s+и\s+(?=(?:сдать|сделать|подготовить|написать|собрать|проверить|доделать|обновить|отправить|нарисовать|купить|прочитать|выучить)(?![а-яё]))/iu,
    )) {
      const m = item.match(estimate)
      const min = m ? +(m[1] || m[3] || 0) * 60 + +(m[2] || 0) : 30
      item = clean(item.replace(estimate, ' ').replace(/\s+/g, ' '))
      if (item)
        tasks.push({ id: uid(), title: item.charAt(0).toUpperCase() + item.slice(1), min, done: false })
    }
  }
  if (!tasks.length) tasks.push({ id: uid(), title: '', min: 30, done: false })
  if (!title)
    title =
      tasks.length === 1
        ? tasks[0].title.slice(0, 90)
        : 'План на ' + (date || fallback).slice(8) + '.' + (date || fallback).slice(5, 7)
  return {
    kind,
    source,
    title,
    due,
    tasks,
    body: source.replace(/^(?:запиши )?(иде[яю]|заметк[ау]|мысль)\s*[:—,-]?\s*/iu, ''),
    actualDate: date,
    actualTime: time,
    warning,
    isUpdate: !!isUpdate,
    target: isUpdate ? found?.id : undefined,
  }
}
