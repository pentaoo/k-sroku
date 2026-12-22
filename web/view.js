import icons from 'icon-map'
import {
  day,
  hm,
  dateOf,
  shift,
  monday,
  minutes,
  clock,
  duration,
  ruDate,
  when,
  plural,
} from './time.js'
import { allTasks } from './model.js'
export const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const icon = (name, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" class="icon" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`
export const button = (act, i, label, cls = 'plain', extra = '') =>
  `<button type="button" class="${cls}" data-act="${act}" ${extra}>${i ? icon(i, 18) : ''}${esc(label)}</button>`
export const ib = (act, i, label, extra = '', cls = 'ib') =>
  `<button type="button" class="${cls}" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${icon(i)}</button>`
export const dot = (p) => `<i class="dot c${p.color}"></i>`
export const cap = (s) => s[0].toUpperCase() + s.slice(1)
const progressLabel = (done, total) =>
  done + ' из ' + total + ' ' + (total % 10 === 1 && total % 100 !== 11 ? 'дела' : 'дел')
export const taskCount = (n) => n + ' ' + plural(n, 'дело', 'дела', 'дел')
export const dateTitle = (d) => ruDate(d, { day: 'numeric', month: 'long' })
export const idAttr = (x) => 'data-id="' + esc(x.id) + '"'
export const row = (a, iconName, name, right = '', extra = '') =>
  `<button type="button" class="row" data-act="${a}" ${extra}>${iconName ? icon(iconName, 19) : ''}<span>${esc(name)}</span>${right || icon('chevron-right', 16)}</button>`
export function freeLabel(t) {
  return hm(t.start) + '–' + clock(minutes(hm(t.start)) + t.min)
}
const pages = [
  ['today', 'sun', 'Сегодня'],
  ['week', 'calendar-days', 'Неделя'],
  ['projects', 'layers', 'Проекты'],
  ['notes', 'notebook', 'Заметки'],
  ['history', 'history', 'Изменения'],
]
export const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
function nav(view) {
  const links = pages
    .slice(0, 4)
    .map(
      ([key, i, title]) =>
        `<button type="button" class="navitem" ${view === key ? 'aria-current="page"' : ''} data-act="${key}">${icon(i, 22)}${title}</button>`,
    )
    .join('')
  const action =
    view === 'notes'
      ? ['newNote', 'Новая заметка']
      : view === 'projects'
        ? ['newProject', 'Новый проект']
        : ['add', 'Добавить дело']
  return `<div class="topbar across"><button type="button" data-act="today" class="logo"><span class="mark"></span>К сроку</button>
     <div class="inline">${ib('search', 'search', 'Поиск')}${ib('dayMenu', 'menu', 'Меню')}</div></div>
     <div class="dock">${button(action[0], 'plus', action[1], 'primary addmain')}<nav aria-label="Разделы">${links}</nav></div>`
}
function heading(view, date, today) {
  if (view !== 'today')
    return `<header class="head"><h1>${pages.find((v) => v[0] === view)[2]}</h1>
     ${view === 'week' ? button('calendar', 'calendar-days', range(date), 'plain blue') : view === 'projects' ? ib('export', 'calendar-arrow-down', 'Экспорт в календарь') : ''}</header>`
  const title =
    date === today
      ? 'Сегодня'
      : date === shift(today, 1)
        ? 'Завтра'
        : date === shift(today, -1)
          ? 'Вчера'
          : dateTitle(date)
  const sub =
    cap(ruDate(date, { weekday: 'long' })) + (title === dateTitle(date) ? '' : ', ' + dateTitle(date))
  return `<header class="dayhead"><h1>${title}</h1>
    <button data-act="calendar" class="datelink" type="button">${sub} ${icon('chevron-down', 18)}</button></header>`
}
function range(date) {
  const a = monday(date),
    b = shift(a, 6)
  return (a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(-2)) : dateTitle(a)) + ' – ' + dateTitle(b)
}
export function miniCal(view, tasks, today, blocks) {
  const month = view.month || view.date.slice(0, 7)
  const first = month + '-01'
  const start = monday(first)
  const end = shift(first, 32).slice(0, 7) + '-01'
  const n = Math.ceil((dateOf(end) - dateOf(start)) / 604800000) * 7
  const marked = new Set([
    ...tasks.filter((t) => !t.done).map((t) => day(t.start)),
    ...blocks.map((b) => b.date),
  ])
  return `<section class="cal"><div class="across"><h3>${cap(ruDate(first, { month: 'long', year: 'numeric' }).replace(/\s*г\.$/, ''))}</h3><div class="inline">${ib('monthBack', 'chevron-left', 'Предыдущий месяц')}${ib('monthNext', 'chevron-right', 'Следующий месяц')}</div></div>
   <div class="month">${days.map((name) => '<span>' + name + '</span>').join('')}${Array.from(
     { length: n },
     (_, i) => {
       const d = shift(start, i)
       return `<button class="${d === view.date ? 'selected ' : ''}${d === today ? 'today ' : ''}${d.slice(0, 7) !== month ? 'away ' : ''}${marked.has(d) ? 'marked' : ''}" data-act="date" data-date="${d}" aria-pressed="${d === view.date}" aria-label="${dateTitle(d)}">${Number(d.slice(-2))}</button>`
     },
   ).join('')}</div></section>`
}
export function taskRow(t, inProject = false) {
  const params = idAttr(t) + ' data-project="' + t.p.id + '"'
  return `<article class="task ${t.done ? 'done' : ''}">
    <button type="button" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Вернуть в план' : 'Выполнить'} «${esc(t.title)}»" data-act="toggle" ${params} class="check"><span>${icon('check', 16)}</span></button>
    <button type="button" class="taskmain" data-act="actions" ${params}>
      <span class="taskcopy"><span class="tasktitle">${esc(t.title)}</span>
        <span class="caption">${inProject ? dateTitle(t.start) : duration(t.min)}</span></span>
      <span class="slot">${hm(t.start)}</span></button></article>`
}
function timeline(s, tasks, date) {
  const blocks = s.blocks
    .filter((b) => !b.date || b.date === date)
    .map((b) => ({ ...b, block: true, start: date + 'T' + b.from }))
  const show = [...tasks, ...blocks].sort((a, b) => a.start.localeCompare(b.start))
  return show
    .map((t) =>
      t.block
        ? `<button class="event" data-act="block" ${idAttr(t)}>${icon('calendar-clock')}<span>${esc(t.title)}<small>${t.date ? 'Событие' : 'Каждый день'}</small></span>${t.from}–${t.to}</button>`
        : taskRow(t),
    )
    .join('')
}
function week(s, tasks, date, today) {
  return (
    `<div class="across pagebar"><div class="inline">${ib('prev', 'chevron-left', 'Предыдущая неделя')}${button('todayWeek', '', 'Эта неделя', 'secondary')}${ib('next', 'chevron-right', 'Следующая неделя')}</div>${ib('export', 'calendar-arrow-down', 'Экспорт в календарь')}</div>` +
    days
      .map((name, i) => {
        const d = shift(monday(date), i),
          ts = tasks.filter((t) => day(t.start) === d)
        return `<section class="weeksection"><button class="datebutton ${today === d ? 'blue' : ''}" data-act="date" data-date="${d}">${name}, ${dateTitle(d)}${icon('chevron-right', 16)}</button>${ts.length || s.blocks.some((b) => !b.date || b.date === d) ? timeline(s, ts, d) : button('atDate', 'plus', 'Нет дел · добавить', 'free', 'data-date="' + d + '"')}</section>`
      })
      .join('')
  )
}
export function projectTile(p, today) {
  const n = p.tasks.filter((t) => t.done).length
  return `<button class="tile" data-act="project" ${idAttr(p)}><strong>${dot(p)}${esc(p.title)}</strong><span>${n === p.tasks.length ? 'Готово' : when(p.due, today)}</span><div class="inline"><progress max="${p.tasks.length}" value="${n}" aria-label="Готово"></progress>${progressLabel(n, p.tasks.length)}</div></button>`
}
export const noteTile = (n, today) =>
  `<button class="tile note" data-act="note" ${idAttr(n)}><span>${n.kind === 'idea' ? icon('lightbulb', 17) + ' Идея' : icon('notebook-pen', 17) + ' Заметка'} · ${when(day(n.at), today)}</span><p>${esc(n.body)}</p></button>`
function incoming(messages) {
  if (!messages.length) return ''
  const n = messages[0]
  return `<section class="incoming">
    <div class="across"><button type="button" data-act="inbox" class="mailhead">${icon('inbox', 20)}Из Telegram${messages.length > 1 ? ' · ' + messages.length : ''}${icon('chevron-right', 16)}</button>
    ${ib('removeInbox', 'x', 'Убрать сообщение', idAttr(n))}</div>
    <button class="snippet" data-act="message" ${idAttr(n)}>${esc(n.text)}</button>
    <button type="button" data-act="parseMessage" ${idAttr(n)} class="primary parse">${icon('sparkles')}Разобрать</button>
    ${messages.length > 1 ? button('inbox', '', 'Все сообщения (' + messages.length + ')', 'plain blue allmail') : ''}</section>`
}
function todayList(s, v, current, info) {
  const done = current.filter((t) => t.done)
  const active = current.filter((t) => !t.done)
  const busy = s.blocks.some((b) => !b.date || b.date === v.date)
  if (!current.length && !busy) {
    if (s.inbox.length) return ''
    const hint = info.harness
      ? 'Перешлите сообщение в Харнес или добавьте дело здесь.'
      : info.telegram
        ? 'Перешлите сообщение боту или добавьте дело здесь.'
        : 'Вставьте сообщение или напишите, что нужно сделать.'
    return `<section class="empty first"><div class="air" aria-hidden="true"></div><h2>Пока нет дел</h2><p>${hint}</p>
      ${button('example', 'sparkles', 'Попробовать пример', 'plain blue')}</section>`
  }
  const left = active.reduce((n, t) => n + t.min, 0)
  return `<div class="tasks">${left ? `<p class="remaining">${taskCount(active.length)} · ${duration(left)}</p>` : done.length ? '<p class="finished">Все дела выполнены</p>' : ''}
    ${busy || active.length ? timeline(s, active, v.date) : ''}
    ${done.length ? button('filter', v.hide ? 'chevron-right' : 'chevron-down', 'Выполнено · ' + done.length, 'plain filter', 'aria-expanded="' + !v.hide + '"') : ''}
    <div ${v.hide ? 'hidden' : ''}>${done.map((t) => taskRow(t)).join('')}</div></div>`
}
export function render(s, v, now, info = {}) {
  const today = day(now),
    tasks = allTasks(s),
    current = tasks.filter((t) => day(t.start) === v.date),
    what = v.page
  const overdue = tasks.find((t) => !t.done && day(t.start) < today)
  const missed =
    what === 'today' && v.date === today && overdue
      ? row(
          'editProject',
          'calendar-clock',
          'Осталось с прошлых дней · ' + overdue.p.title,
          '',
          idAttr(overdue.p),
        )
      : ''
  let content
  if (what === 'today') content = todayList(s, v, current, info)
  else if (what === 'week') content = week(s, tasks, v.date, today)
  else if (what === 'history')
    content =
      s.history
        .map(
          (h) =>
            `<article class="change"><small>${when(h.at, today)}</small><strong>${esc(h.title)}</strong><div>${esc(h.detail)}</div></article>`,
        )
        .join('') || '<div class="empty">Изменений пока нет</div>'
  else {
    const projects = what === 'projects',
      list = projects ? s.projects : s.notes
    content = list.length
      ? `<div class="tiles">${list.map((x) => (projects ? projectTile(x, today) : noteTile(x, today))).join('')}</div>`
      : `<section class="empty">${icon(projects ? 'layers' : 'notebook', 34)}<h3>${projects ? 'Пока нет проектов' : 'Пока нет заметок'}</h3><p>${projects ? 'Соберите связанные дела в один план.' : 'Запишите мысль, чтобы вернуться к ней позже.'}</p></section>`
  }
  return `${nav(what)}<main id="main" tabindex="-1">${heading(what, v.date, today)}<div id="timer"></div>
    ${what === 'today' ? incoming(s.inbox) : ''}${missed}${content}</main>`
}
