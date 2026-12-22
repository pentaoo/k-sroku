import { day, hm, shift, clock, minutes, duration, validDay, validTime, validMoment } from './time.js'

export function requireThat(flag, message) {
  if (!flag) throw new Error(message)
}
export function checkHours(hours) {
  requireThat(
    hours && validTime(hours.from) && validTime(hours.to) && hours.from < hours.to,
    'Проверьте начало и конец рабочего дня.',
  )
  requireThat([0, 5, 10, 15, 30].includes(hours.gap), 'Выберите длительность перерыва.')
}
export function checkBlock(b) {
  requireThat(
    (b.date === '' || validDay(b.date)) && validTime(b.from) && validTime(b.to) && b.from < b.to,
    'Проверьте день и время занятости.',
  )
}

// Construct free intervals only once. Calendar events are hard boundaries. Rest
// between two tasks is enforced both within a new plan and across projects.
export function freeTime(state, now, due, except = '', skipExamples = false) {
  const { hours, blocks, projects } = state
  const taken = new Map()
  const recurring = []
  function reserve(d, start, end) {
    if (!d) {
      recurring.push([start, end])
      return
    }
    if (!taken.has(d)) taken.set(d, [])
    taken.get(d).push([start, end])
  }
  for (const b of blocks) reserve(b.date, minutes(b.from), minutes(b.to))
  for (const p of projects) {
    if (p.id === except || (skipExamples && p.example)) continue
    for (const t of p.tasks) {
      if (t.done || !t.start) continue
      const m = minutes(hm(t.start))
      reserve(day(t.start), m - hours.gap, m + t.min + hours.gap)
    }
  }
  const slots = []
  for (let d = day(now); d <= day(due); d = shift(d, 1)) {
    let cursor = Math.max(minutes(hours.from), d === day(now) ? Math.ceil(minutes(hm(now)) / 5) * 5 : 0)
    const limit = Math.min(minutes(hours.to), d === day(due) ? minutes(hm(due)) : 1440)
    if (cursor >= limit) continue
    for (const [a, b] of [...recurring, ...(taken.get(d) || [])].sort((u, v) => u[0] - v[0])) {
      if (a >= limit) break
      if (a > cursor) slots.push({ d, a: cursor, b: a })
      cursor = Math.max(cursor, b)
    }
    if (cursor < limit) slots.push({ d, a: cursor, b: limit })
  }
  return slots
}

function ordered(tasks, slots, gap) {
  let i = 0,
    cursor = 0
  const positions = new Map()
  for (const t of tasks) {
    while (i < slots.length && Math.max(slots[i].a, cursor) + t.min > slots[i].b) {
      i++
      cursor = 0
    }
    if (i >= slots.length) return null
    const s = slots[i],
      m = Math.max(s.a, cursor)
    positions.set(t.id, s.d + 'T' + clock(m))
    cursor = m + t.min + gap
  }
  return positions
}

// Only independent tasks reach here. Pack longer items first, search alternative
// windows when a greedy choice fails. Equivalent empty windows need one visit.
function flexible(tasks, slots, gap) {
  const sorted = [...tasks].sort((a, b) => b.min - a.min)
  const free = slots.map((s) => s.b - s.a)
  const bins = slots.map(() => [])
  let budget = 24000
  function fit(index) {
    if (index === sorted.length) return true
    const t = sorted[index],
      seen = new Set()
    for (let i = 0; i < slots.length; i++) {
      if (--budget < 0) return false
      const size = free[i]
      if (size < t.min || seen.has(size)) continue
      seen.add(size)
      free[i] -= t.min + gap
      bins[i].push(t)
      if (fit(index + 1)) return true
      bins[i].pop()
      free[i] = size
    }
    return false
  }
  if (!fit(0)) return null
  return ordered(bins.flat(), slots, gap)
}

export function plan(state, project, now, skipExamples = false) {
  const { tasks, due } = project
  const open = tasks.filter((t) => !t.done)
  requireThat(validMoment(due), 'Укажите дату и время сдачи.')
  requireThat(!open.length || due > now, 'Этот срок уже прошёл. Выберите новую дату или время.')
  requireThat(day(due) <= shift(now, 366), 'План можно составить на год вперёд.')
  const start = project.earliest && project.earliest > day(now) ? project.earliest + 'T00:00' : now
  requireThat(!open.length || start < due, 'Дата начала позже срока. Выберите более раннее начало.')
  const slots = freeTime(state, start, due, project.id, skipExamples)
  const total = slots.reduce((n, s) => n + s.b - s.a, 0)
  const needed = open.reduce((n, t) => n + t.min, 0)
  const result = { total, needed }
  if (total < needed)
    return {
      ...result,
      error: 'Не хватает ' + duration(needed - total) + '. Сдвиньте срок или уменьшите объём работы.',
    }
  const longest = Math.max(0, ...slots.map((s) => s.b - s.a))
  const oversized = open.find((t) => t.min > longest)
  if (oversized)
    return {
      ...result,
      error:
        'Самое длинное окно — ' +
        duration(longest) +
        '. Разделите «' +
        oversized.title +
        '» на части или измените срок.',
    }
  let pos = ordered(open, slots, state.hours.gap)
  if (!pos) {
    pos = flexible(open, slots, state.hours.gap)
    if (!pos)
      return {
        ...result,
        error: 'Не удалось разместить всё целиком. Измените перерывы, занятость или срок.',
      }
    result.reordered = true
    if (!project.flex)
      result.error =
        'В исходном порядке дела не помещаются. Разрешите поменять их местами, если они независимы.'
  }
  result.tasks = tasks.map((t) => (t.done ? t : { ...t, start: pos.get(t.id) }))
  return result
}

export function overlaps(state, block) {
  return state.projects
    .flatMap((p) => p.tasks)
    .filter(
      (t) =>
        !t.done &&
        t.start &&
        (!block.date || day(t.start) === block.date) &&
        hm(t.start) < block.to &&
        minutes(hm(t.start)) + t.min > minutes(block.from),
    )
}
