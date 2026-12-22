import test from 'node:test'
import assert from 'node:assert/strict'
import { day, hm, addMinutes, shift } from '../web/time.js'
import { parseInput, extractDeadline } from '../web/intake.js'
import {
  empty,
  examples,
  adaptToEvent,
  validate,
  transition,
  preview,
  quick,
  idea,
  stripExamples,
} from '../web/model.js'
import { calendar } from '../web/calendar.js'

const now = '2026-12-21T10:00'
const today = day(now)
const msg =
  'Сайт:\n– Сверстать статью 30 мин\n– Доделать визуал 45 минут\n– Собрать стайлгайд 20 мин\nЭто всё, что от меня требуется к четвергу.'
function make(text = msg) {
  const { title, due, tasks, source } = parseInput(text, now)
  return { id: 'p', title, due, tasks, source, flex: false, color: 0 }
}
function save(s, p, at = now) {
  const r = preview(s, p, at)
  assert.ok(!r.error, r.error)
  return transition(s, { type: 'plan', value: p, shown: r.tasks.map((t) => t.start).join() }, at)
}
function busy(id, from, to, date = today) {
  return { id, title: 'Занятие', from, to, date }
}
test('общий срок не становится четвёртым делом', () => {
  const p = make()
  assert.equal(p.title, 'Сайт')
  assert.equal(p.due, '2026-12-24T21:00')
  assert.deepEqual(
    p.tasks.map((t) => [t.title, t.min]),
    [
      ['Сверстать статью', 30],
      ['Доделать визуал', 45],
      ['Собрать стайлгайд', 20],
    ],
  )
  assert.equal(
    make(
      '– Выбрать обложку\n– Сверстать статью\n– Стайл гайд\nЭто всё, что от меня требуется к четвергу.',
    ).tasks.length,
    3,
  )
})
test('даты, високосный год, относительные сроки и неоднозначность', () => {
  for (const [text, expected] of [
    ['в понедельник', '2026-12-21'],
    ['завтра', '2026-12-22'],
    ['послезавтра', '2026-12-23'],
    ['к четвергу', '2026-12-24'],
    ['к 25.12.2026', '2026-12-25'],
    ['на 3 января', '2027-01-03'],
    ['02/02', '2027-02-02'],
    ['2027-01-07', '2027-01-07'],
  ]) {
    assert.equal(extractDeadline(text, today).date, expected, text)
  }
  assert.equal(extractDeadline('29 февраля 2028', today).date, '2028-02-29')
  for (const text of [
    'к 32.01',
    'до 30 февраля',
    'в 33:22',
    'в пятницу или в субботу',
    'с 10:30 до 11:30',
  ]) {
    assert.ok(extractDeadline(text, today).warning, text)
  }
  assert.equal(make('Сдать к завтрашнему дню').due, '2026-12-22T21:00')
  assert.equal(make('Редактура 1 ч 20 мин к пятнице в 17:00').tasks[0].min, 80)
  assert.equal(parseInput('Идея: бумажный самолёт', now).kind, 'idea')
  assert.equal(parseInput('Заметка: контакты', now).kind, 'note')
  assert.equal(parseInput('Созвон завтра в 12:00', now).kind, 'block')
})
test('из распознанной фразы получаются два действия', () => {
  const p = make('Подготовить обложку за 45 минут и сдать проект к пятнице.')
  assert.deepEqual(
    p.tasks.map((x) => x.title),
    ['Подготовить обложку', 'Сдать проект'],
  )
  assert.equal(p.tasks[0].min, 45)
})
test('срок меняется на существующем проекте, выполненное остаётся, независимые дела помещаются после перестановки', () => {
  let s = save(empty(), make())
  const t = s.projects[0].tasks[0]
  s = transition(s, { type: 'toggle', project: 'p', id: t.id }, now)
  s.blocks = [busy('a', '14:30', '14:40'), busy('b', '15:00', '16:00'), busy('c', '16:45', '18:00')]
  const now2 = today + 'T14:30'
  const input = parseInput('Сайт сдаём сегодня в 17:00', now2, s.projects)
  assert.equal(input.target, 'p')
  assert.equal(input.isUpdate, true)
  assert.equal(input.due, today + 'T17:00')
  assert.equal(parseInput('Сайт: сверстать лендинг к пятнице', now, s.projects).isUpdate, false)
  const p = { ...s.projects[0], due: input.due, source: input.source }
  const before = structuredClone(s)
  const result = preview(s, p, now2)
  assert.ok(result.reordered)
  assert.match(result.error, /независимы/)
  assert.throws(() => transition(s, { type: 'plan', value: p }, now2), /порядке/)
  assert.deepEqual(s, before)
  s = save(s, { ...p, flex: true }, now2)
  assert.deepEqual(
    s.projects[0].tasks.map((t) => [hm(t.start), t.done]),
    [
      ['10:00', true],
      ['16:00', false],
      ['14:40', false],
    ],
  )
  assert.equal(s.projects.length, 1)
  assert.match(s.history[0].detail, /→/)
  assert.throws(() => preview(s, { ...p, tasks: p.tasks.slice(1) }, now2), /Выполненное/)
  const blocked = { ...s, blocks: [...s.blocks, busy('d', '16:30', '16:45')] }
  assert.match(preview(blocked, { ...p, flex: true }, now2).error, /15 мин/)
})
test('время занято и в другие дни, блоки, шаг 5 минут, лимиты, нет частичной записи', () => {
  let s = empty()
  s.blocks = [busy('a', '09:00', '10:00', ''), busy('b', '10:15', '21:00')]
  const out = preview(s, make(), now)
  assert.equal(out.tasks[0].start, shift(now, 1) + 'T10:00')
  assert.equal(out.tasks[1].start, shift(now, 1) + 'T10:35')
  assert.equal(preview(empty(), make(), today + 'T10:01').tasks[0].start, today + 'T10:05')
  assert.throws(() => preview(s, { ...make(), due: today + 'T09:00' }, now), /прошёл/)
  assert.throws(() => preview(s, { ...make(), due: '2030-01-15T15:00' }, now), /год/)
  assert.throws(() => preview(s, { ...make(), tasks: [] }, now), /от 1/)
  assert.equal(s.projects.length, 0)
})
test('повторное сохранение, конкурирующий план, устаревший расчёт и дубликат', () => {
  const p = make()
  const shown = preview(empty(), p, now)
    .tasks.map((t) => t.start)
    .join()
  const s = save(empty(), p)
  assert.equal(save(s, s.projects[0]).projects.length, 1)
  assert.throws(() => preview(s, { ...p, id: 'other' }, now), /уже есть/)
  assert.throws(
    () => transition(empty(), { type: 'plan', value: p, shown }, today + 'T10:15'),
    /Пересчитайте/,
  )
  const q = { ...make('Письмо к завтра'), id: 'q' }
  assert.equal(hm(preview(s, q, now).tasks[0].start), '11:50')
  assert.throws(
    () => transition(s, { type: 'block', value: busy('L', '10:00', '11:00') }, now),
    /проверьте время/,
  )
})
test('короткое дело, забытая идея, завершение и возврат, удаление примеров', () => {
  let s = examples(today)
  const t = quick(s, now)
  assert.equal(t.min, 15)
  assert.ok(idea(s, now))
  const change = { type: 'toggle', id: t.id, project: t.p.id }
  const complete = transition(s, change, now)
  assert.equal(quick(complete, now), null)
  assert.equal(quick(transition(complete, change, now), now).id, t.id)
  assert.deepEqual(stripExamples(s), empty())
  assert.equal(quick({ ...s, blocks: [busy('b', '10:00', '10:05')] }, now), null)
})
test('календарь не содержит готовых дел, сохраняет UID и правильно экранирует длинные строки', () => {
  const s = examples(today)
  s.projects[0].tasks[1].title = 'Съесть, ещё; этих\\булок\n' + 'ф'.repeat(90)
  const out = calendar(s, s.projects[0].id)
  assert.ok(!out.includes('Собрать референсы'))
  assert.match(out, /Съесть\\, ещё\\;/)
  assert.match(out, /DTSTART:20261221T113000/)
  for (const line of out.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.throws(() => calendar(empty()), /Нет открытых дел/)
})
test('испорченные копии отклоняются до изменения', () => {
  for (const bad of [
    null,
    { ...empty(), format: 2 },
    { ...empty(), projects: [{ id: '<b>' }] },
    { ...empty(), hours: { from: '09:00', to: '09:00' } },
    { ...empty(), blocks: [busy('1', '24:00', '26:00')] },
  ])
    assert.throws(() => validate(bad))
})
test('300 наборов: нет пересечений, превышения срока или записи вне рабочих часов', () => {
  let seed = 99
  const random = (n) => {
    seed = (seed * 48271) % 2147483647
    return seed % n
  }
  let valid = 0
  for (let i = 0; i < 300; i++) {
    const s = empty()
    s.blocks = [busy('a', '11:00', '12:30', ''), busy('b', '14:00', '16:00', '')]
    const p = make()
    p.due = shift(now, random(3)) + 'T19:00'
    p.tasks = Array.from({ length: random(12) + 1 }, (_, i) => ({
      title: 'Шаг ' + i,
      id: 'step_' + i,
      min: 5 + random(130),
      done: false,
    }))
    p.flex = true
    const result = preview(s, p, now)
    if (result.error) continue
    valid++
    const tasks = result.tasks.slice().sort((a, b) => a.start.localeCompare(b.start))
    let last = now
    for (const t of tasks) {
      const end = addMinutes(t.start, t.min)
      assert.ok(t.start >= last && end <= p.due)
      assert.ok(hm(t.start) >= '09:00' && hm(end) <= '21:00')
      for (const b of s.blocks) assert.ok(hm(t.start) >= b.to || hm(end) <= b.from)
      last = addMinutes(end, s.hours.gap)
    }
  }
  assert.ok(valid > 60)
})
test('новое событие переносит дела только после подтверждения, при ошибке откат', () => {
  const s = save(empty(), make())
  const b = busy('B', '10:00', '11:30')
  const proposal = adaptToEvent(s, b, now)
  assert.equal(proposal.tasks.length, 3)
  assert.equal(s.blocks.length, 0)
  assert.equal(hm(s.projects[0].tasks[0].start), '10:00')
  const next = transition(s, { type: 'block', value: b, signature: proposal.signature }, now)
  assert.equal(hm(next.projects[0].tasks[0].start), '11:30')
  assert.equal(next.blocks.length, 1)
  assert.throws(() => adaptToEvent(s, busy('C', '09:00', '22:00', ''), now), /хватает/)
  assert.equal(s.blocks.length, 0)
  const later = save(empty(), { ...make(), earliest: '2026-12-23' })
  assert.equal(later.projects[0].tasks[0].start, '2026-12-23T09:00')
})
