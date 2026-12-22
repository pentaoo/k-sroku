import { day, shift, validDay, validMoment, minutes, hm, uid } from './time.js'
import { requireThat as check, checkBlock, checkHours, plan, overlaps } from './schedule.js'

const limits = { projects: 200, notes: 500, blocks: 300, inbox: 50, history: 200 }
const string = (s, n = 200) => typeof s === 'string' && s.length <= n
const name = (s, n) => string(s, n) && !!s.trim()
const unique = (items) => new Set(items.map((i) => i.id)).size === items.length
const idOK = (id) => typeof id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(id)
function validateTask(t, scheduled) {
  check(idOK(t.id) && name(t.title, 200), 'Введите название дела до 200 символов.')
  check(
    Number.isInteger(t.min) && t.min > 0 && t.min <= 720,
    'Оцените каждое дело в минутах, от 1 до 720.',
  )
  check(typeof t.done === 'boolean', 'Проверьте отметку о выполнении.')
  if (scheduled)
    check(validMoment(t.start) && minutes(hm(t.start)) + t.min <= 1440, 'Проверьте время в расписании.')
}
function validateProject(p, scheduled = true) {
  check(idOK(p.id) && name(p.title, 90), 'Укажите название проекта до 90 символов.')
  check(p.earliest == null || p.earliest === '' || validDay(p.earliest), 'Проверьте дату начала.')
  check(validMoment(p.due), 'Укажите срок.')
  check(
    string(p.source, 6000) &&
      typeof p.flex === 'boolean' &&
      Number.isInteger(p.color) &&
      p.color >= 0 &&
      p.color <= 5,
    'Проверьте цвет, порядок дел и длину сообщения.',
  )
  check(
    Array.isArray(p.tasks) && p.tasks.length > 0 && p.tasks.length <= 30 && unique(p.tasks),
    'Добавьте от 1 до 30 разных дел.',
  )
  p.tasks.forEach((t) => validateTask(t, scheduled))
}
export function validate(s) {
  check(
    s?.format === 1 && Number.isSafeInteger(s.rev) && s.rev >= 0,
    'Неверная версия данных. Выберите резервную копию «К сроку».',
  )
  checkHours(s.hours)
  for (const [key, limit] of Object.entries(limits)) {
    const list = s[key]
    check(
      Array.isArray(list) && list.length <= limit && unique(list) && list.every((x) => idOK(x.id)),
      'Неверный список или достигнут лимит записей (' + limit + ').',
    )
  }
  s.projects.forEach((p) => validateProject(p))
  for (const n of s.notes)
    check(
      name(n.body, 6000) && ['idea', 'note'].includes(n.kind) && validMoment(n.at),
      'Проверьте текст заметки.',
    )
  for (const b of s.blocks) {
    checkBlock(b)
    check(name(b.title), 'Укажите название события.')
  }
  for (const item of s.inbox)
    check(name(item.text, 6000) && validMoment(item.at), 'Проверьте входящее сообщение.')
  for (const e of s.history)
    check(
      name(e.title, 240) &&
        string(e.detail, 600) &&
        validMoment(e.at) &&
        (!e.project || idOK(e.project)),
      'Не удалось прочитать историю.',
    )
  check(JSON.stringify(s).length < 1800000, 'Мало места. Экспортируйте данные и удалите старые записи.')
  return s
}
export function empty() {
  return {
    format: 1,
    rev: 0,
    hours: { from: '09:00', to: '21:00', gap: 5 },
    blocks: [],
    projects: [],
    notes: [],
    inbox: [],
    history: [],
  }
}
export function examples(today) {
  const s = empty()
  function project(title, color, days, tasks) {
    s.projects.push({
      id: uid(),
      example: true,
      title,
      color,
      due: shift(today, days) + 'T18:00',
      source: '',
      flex: false,
      tasks: tasks.map(([title, d, time, min, done = false]) => ({
        title,
        id: uid(),
        done,
        min,
        start: shift(today, d) + 'T' + time,
      })),
    })
  }
  project('Айдентика', 0, 1, [
    ['Собрать референсы', 0, '09:00', 30, true],
    ['Доработать логотип', 0, '11:30', 45],
    ['Собрать гайд по цветам', 1, '10:00', 40],
  ])
  project('Сайт студии', 1, 2, [
    ['Обновить тексты на главной', 0, '10:00', 45, true],
    ['Сверстать страницу проекта', 0, '14:00', 60],
    ['Проверить мобильную версию', 1, '11:00', 35],
  ])
  project('Презентация', 2, 4, [
    ['Подобрать шрифты', 0, '16:00', 15],
    ['Собрать первые слайды', 0, '17:30', 30],
    ['Сделать обложку', 2, '11:00', 30],
    ['Записать выступление', 3, '13:00', 30],
  ])
  s.notes.push({
    example: true,
    id: uid(),
    kind: 'idea',
    body: 'Попробовать обложку с крупной типографикой и одной фотографией.',
    at: shift(today, -4) + 'T14:00',
  })
  s.history.push({
    example: true,
    id: uid(),
    at: shift(today, -1) + 'T18:10',
    title: 'Айдентика',
    detail: 'Срок перенесён на день. Готовые дела сохранены.',
    project: s.projects[0].id,
  })
  return validate(s)
}
export function stripExamples(s) {
  return {
    ...s,
    ...Object.fromEntries(
      ['projects', 'notes', 'history'].map((k) => [k, s[k].filter((x) => !x.example)]),
    ),
  }
}
export function allTasks(s) {
  return s.projects
    .flatMap((p) => p.tasks.map((t) => ({ ...t, p })))
    .sort((a, b) => a.start.localeCompare(b.start))
}
export function quick(s, now, limit = 15) {
  const today = day(now)
  const m = minutes(hm(now))
  if (s.blocks.some((b) => (!b.date || b.date === today) && minutes(b.from) <= m && m < minutes(b.to)))
    return null
  const until = Math.min(
    1440,
    ...s.blocks
      .filter((b) => (!b.date || b.date === today) && minutes(b.from) > m)
      .map((b) => minutes(b.from)),
  )
  const tasks = allTasks(s).filter((t) => !t.done)
  return (
    tasks
      .filter(
        (t) =>
          t.min <= Math.min(limit, until - m) &&
          (t.p.flex || t.p.tasks.find((v) => !v.done)?.id === t.id),
      )
      .sort((a, b) => a.p.due.localeCompare(b.p.due))[0] || null
  )
}
export function idea(s, now, query = '') {
  const terms =
    (
      query ||
      allTasks(s)
        .filter((t) => !t.done && day(t.start) === day(now))
        .map((t) => t.title)
        .join(' ')
    )
      .toLowerCase()
      .match(/[а-яёa-z]{4,}/gu) || []
  return s.notes
    .filter((n) => n.kind === 'idea' && day(n.at) < day(now))
    .map((n) => ({ n, rank: terms.filter((t) => n.body.toLowerCase().includes(t.slice(0, 4))).length }))
    .sort((a, b) => b.rank - a.rank || a.n.at.localeCompare(b.n.at))[0]?.n
}
const replace = (list, obj) =>
  list.some((i) => i.id === obj.id) ? list.map((i) => (i.id === obj.id ? obj : i)) : [obj, ...list]
const shortDate = (s) => s.slice(8, 10) + '.' + s.slice(5, 7) + ' в ' + hm(s)
export function preview(s, p, now, removeExamples = false) {
  validateProject(p, false)
  const first = s.projects.find((x) => x.id === p.id)
  const prevDone = first?.tasks.filter((t) => t.done) || []
  check(
    prevDone.every((d) =>
      p.tasks.some(
        (t) => t.id === d.id && t.done && t.start === d.start && t.min === d.min && t.title === d.title,
      ),
    ),
    'Выполненное дело изменилось. Откройте проект заново.',
  )
  check(
    p.tasks.every((t) => !t.done || prevDone.some((d) => d.id === t.id)),
    'Сначала сохраните план, затем отметьте дела.',
  )
  check(
    !s.projects.some(
      (x) =>
        x.id !== p.id &&
        (!removeExamples || !x.example) &&
        (x.title.toLowerCase() === p.title.toLowerCase() || (p.source.trim() && x.source === p.source)),
    ),
    'Такой проект уже есть. Откройте его или выберите другое название и сообщение.',
  )
  return plan(s, p, now, removeExamples)
}
// Simulate adding an event against a snapshot. Confirm exactly the changes
// that were shown to the user, or leave the event and every project untouched.
export function adaptToEvent(s, b, now) {
  checkBlock(b)
  check(name(b.title), 'Укажите название события.')
  check(
    !s.blocks.some(
      (v) =>
        v.id !== b.id && (!v.date || !b.date || b.date === v.date) && v.from < b.to && v.to > b.from,
    ),
    'На это время уже есть событие.',
  )
  const touched = new Set(overlaps(s, b))
  const affected = s.projects
    .filter((p) => p.tasks.some((t) => touched.has(t)))
    .sort((a, b) => a.due.localeCompare(b.due))
  const shadow = {
    ...s,
    blocks: replace(s.blocks, b),
    projects: s.projects.filter((p) => !affected.includes(p)),
  }
  const tasks = []
  for (const p of affected) {
    const result = plan(shadow, p, now)
    check(!result.error, 'Проект «' + p.title + '». ' + result.error + ' Исходный план сохранён.')
    shadow.projects.push({ ...p, tasks: result.tasks })
    for (const [i, t] of result.tasks.entries()) {
      if (t.start !== p.tasks[i].start) tasks.push({ ...t, was: p.tasks[i].start })
    }
  }
  return {
    tasks,
    affected,
    projects: s.projects.map((p) =>
      affected.includes(p) ? shadow.projects.find((q) => q.id === p.id) : p,
    ),
    signature: JSON.stringify(tasks.map((t) => [t.id, t.start])),
  }
}
export function transition(state, cmd, now) {
  let s = cmd.clearExamples ? stripExamples(state) : { ...state }
  const log = (title, detail = '', project) => {
    s.history = [
      {
        id: uid(),
        at: now,
        title,
        detail,
        project,
        example: !!s.projects.find((p) => p.id === project)?.example,
      },
      ...s.history,
    ].slice(0, limits.history)
  }
  if (cmd.inbox) {
    check(
      s.inbox.some((i) => i.id === cmd.inbox),
      'Сообщение уже разобрано.',
    )
    s.inbox = s.inbox.filter((n) => n.id !== cmd.inbox)
  }
  switch (cmd.type) {
    case 'plan': {
      const p = cmd.value
      const old = s.projects.find((v) => v.id === p.id)
      const result = preview(s, p, now)
      check(!result.error, result.error)
      check(
        result.tasks.map((t) => t.start).join() === cmd.shown,
        'Время изменилось. Пересчитайте план перед сохранением.',
      )
      const project = {
        id: p.id,
        title: p.title.trim(),
        source: p.source,
        earliest: p.earliest || '',
        tasks: result.tasks,
        color: p.color,
        flex: p.flex,
        due: p.due,
        example: !!old?.example,
      }
      s.projects = replace(s.projects, project)
      const change = old
        ? p.due === old.due
          ? 'План обновлён'
          : shortDate(old.due) + ' → ' + shortDate(p.due)
        : 'Новый проект до ' + shortDate(p.due)
      log(project.title, change + (result.reordered ? ' · порядок изменён' : ''), p.id)
      break
    }
    case 'toggle': {
      const p = s.projects.find((p) => p.id === cmd.project)
      const t = p?.tasks.find((t) => t.id === cmd.id)
      check(t, 'Дело не найдено. Обновите страницу.')
      if (t.done) {
        const block = {
          date: day(t.start),
          from: hm(t.start),
          to: hm(new Date(Date.parse(t.start + ':00Z') + t.min * 60000).toISOString()),
        }
        check(
          !overlaps(s, block).length &&
            !s.blocks.some(
              (b) => (!b.date || b.date === block.date) && block.from < b.to && b.from < block.to,
            ),
          'Это время уже занято. Перенесите пересекающееся дело.',
        )
      }
      s.projects = replace(s.projects, { ...p, tasks: replace(p.tasks, { ...t, done: !t.done }) })
      log(t.title, (t.done ? 'Снова в плане' : 'Выполнено') + ' · ' + p.title, p.id)
      break
    }
    case 'hours':
      checkHours(cmd.value)
      s.hours = cmd.value
      log('Рабочее время обновлено', 'Изменения действуют для новых расчётов.')
      break
    case 'note': {
      const n = cmd.value
      const old = s.notes.find((x) => x.id === n.id)
      s.notes = replace(s.notes, {
        id: n.id,
        at: now,
        kind: n.kind,
        body: n.body.trim(),
        example: !!old?.example,
      })
      log(n.kind === 'idea' ? 'Идея сохранена' : 'Заметка сохранена')
      break
    }
    case 'block': {
      const b = cmd.value
      const changes = adaptToEvent(s, b, now)
      check(
        !changes.tasks.length || changes.signature === cmd.signature,
        'План изменился. Ещё раз проверьте время события.',
      )
      s.projects = changes.projects
      for (const p of changes.affected) log(p.title, 'Новый план из-за события «' + b.title + '»', p.id)

      s.blocks = replace(s.blocks, b)
      log(b.title, 'Занято с ' + b.from + ' до ' + b.to)
      break
    }
    case 'remove': {
      const key = cmd.list
      check(['projects', 'notes', 'blocks', 'inbox'].includes(key), 'Неизвестный список.')
      const old = s[key].find((o) => o.id === cmd.id)
      check(old, 'Запись уже удалена.')
      s[key] = s[key].filter((o) => o.id !== cmd.id)
      s.history = s.history.filter((e) => e.project !== cmd.id)
      log('Запись удалена')
      break
    }
    case 'examples':
      s = stripExamples(s)
      break
    case 'restore':
      s = validate(cmd.value)
      break
    case 'clear':
      s = empty()
      break
    default:
      throw new Error('Неизвестное действие.')
  }
  return validate({ ...s, rev: state.rev + 1 })
}
