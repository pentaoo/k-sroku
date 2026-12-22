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
import { allTasks, quick, idea } from './model.js'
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
const empty = (i, title, detail, act = 'add', action = 'Добавить') =>
  `<section class="empty">${icon(i, 28)}<h3>${title}</h3><p>${detail}</p>${act ? button(act, 'plus', action, 'secondary') : ''}</section>`
function nav(s, view, today, tasks) {
  const count = tasks.filter((t) => !t.done && day(t.start) === today).length
  const list = pages.map(
    ([key, i, title]) =>
      `<button type="button" class="navitem ${key === view ? 'active' : ''}" ${key === view ? 'aria-current="page"' : ''} data-act="${key}">${icon(i)}${title}${key === 'today' && count ? '<small>' + count + '</small>' : ''}</button>`,
  )
  const mark = `<button type="button" data-act="today" class="logo"><span class="mark"></span>К сроку</button>`
  const install = button('install', 'download', 'Установить', 'navitem')
  const proj = s.projects
    .filter((p) => p.tasks.some((t) => !t.done))
    .slice(0, 8)
    .map(
      (p) =>
        `<button type="button" class="navitem projnav" data-act="project" ${idAttr(p)}>${dot(p)}<span class="cut">${esc(p.title)}</span></button>`,
    )
    .join('')
  return `<aside class="sidebar">${mark}<nav aria-label="Разделы">${list.join('')}</nav>
    <div class="myprojects"><div class="minihead">Мои проекты${ib('newProject', 'plus', 'Новый проект')}</div>${proj || button('newProject', 'plus', 'Создать проект', 'navitem projnav')}</div>
    <div class="bottom">${s.projects.some((p) => p.example) || s.notes.some((n) => n.example) ? button('samples', 'circle-x', 'Убрать примеры', 'navitem muted') : ''}
    ${install}${button('settings', 'settings', 'Настройки', 'navitem')}</div>
  </aside><div class="phonebar">${mark}<div>${ib('search', 'search', 'Поиск')}${ib('settings', 'settings', 'Настройки')}</div></div>
  <nav class="tabs" aria-label="Разделы">${list.slice(0, 2).join('')}${ib('add', 'plus', 'Добавить', '', 'addtab')}${list.slice(2, 4).join('')}</nav>`
}
function heading(view, date, today) {
  const label =
    view === 'today'
      ? today === date
        ? 'Сегодня'
        : day(shift(today, 1)) === date
          ? 'Завтра'
          : day(shift(today, -1)) === date
            ? 'Вчера'
            : dateTitle(date)
      : pages.find((v) => v[0] === view)[2]
  let sub =
    view === 'today'
      ? cap(ruDate(date, { weekday: 'long' })) +
        (label === dateTitle(date) ? '' : ', ' + dateTitle(date))
      : ''
  if (view === 'week') sub = range(date)
  return `<header class="head"><div class="heading"><h1>${label}</h1>${sub ? '<span>' + sub + '</span>' : ''}</div>
   <div class="tools"><button type="button" class="searchbtn" data-act="search" aria-label="Поиск">${icon('search', 18)} Поиск <kbd>⌘ K</kbd></button>
    ${button('add', 'plus', 'Добавить', 'primary')}</div></header>`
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
function strip(selected, tasks, today) {
  const start = monday(selected)
  return `<section class="strip">${ib('prev', 'chevron-left', 'Предыдущая неделя')}${days
    .map((name, i) => {
      const d = shift(start, i)
      return `<button class="${selected === d ? 'selected ' : ''}${d === today ? 'today ' : ''}${tasks.some((t) => day(t.start) === d && !t.done) ? 'marked' : ''}" data-act="date" data-date="${d}" aria-label="${dateTitle(d)}" aria-pressed="${d === selected}"><span>${name}</span>${Number(d.slice(-2))}</button>`
    })
    .join('')}${ib('next', 'chevron-right', 'Следующая неделя')}</section>`
}
function hero(tasks) {
  const total = tasks.length,
    done = tasks.filter((t) => t.done).length
  const left = tasks.reduce((n, t) => n + (t.done ? 0 : t.min), 0)
  const title = left ? 'Осталось ' + duration(left) : total ? 'Всё готово!' : 'Пока нет дел'
  return `<section class="sky"><div class="flight"></div><div class="skycopy"><span>${total ? 'План на день' : 'Новый план'}</span><h2>${title}</h2>
    ${total ? `<div class="inline"><div class="progress"><progress aria-label="Готово" max="${total}" value="${done}"></progress></div><span>${progressLabel(done, total)}</span></div>` : button('example', 'sparkles', 'Попробовать пример', 'frost')}</div></section>`
}
export function taskRow(t, inProject = false) {
  return `<article class="task ${t.done ? 'done' : ''}">
    <button type="button" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Вернуть в план' : 'Выполнить'} «${esc(t.title)}»" data-act="toggle" ${idAttr(t)} data-project="${t.p.id}" class="check"><span>${icon('check', 14)}</span></button>
    <button type="button" class="taskmain" data-act="project" data-id="${t.p.id}"><span class="tasktitle">${esc(t.title)}</span>
    <span class="caption">${inProject ? dateTitle(t.start) : dot(t.p) + '<span class="cut">' + esc(t.p.title) + '</span>'}<i></i>${duration(t.min)}</span></button>
    <button class="slot" data-act="project" data-id="${t.p.id}" aria-label="План на ${hm(t.start)}">${freeLabel(t)}</button>
    ${ib('actions', 'ellipsis', 'Действия с делом «' + t.title + '»', idAttr(t) + ' data-project="' + t.p.id + '"')}</article>`
}
function timeline(s, tasks, date) {
  const blocks = s.blocks
    .filter((b) => !b.date || b.date === date)
    .map((b) => ({ ...b, block: true, start: date + 'T' + b.from }))
  const show = [...tasks, ...blocks].sort((a, b) => a.start.localeCompare(b.start))
  return (
    show
      .map((t) =>
        t.block
          ? `<button class="event" data-act="block" ${idAttr(t)}>${icon('calendar-clock')}<span>${esc(t.title)}<small>${t.date ? 'Событие' : 'Каждый день'}</small></span>${t.from}–${t.to}</button>`
          : taskRow(t),
      )
      .join('') ||
    empty(
      'calendar-plus',
      'Пока без дел',
      'Вставьте сообщение с заданием, чтобы составить план.',
      'example',
      'Вставить пример',
    )
  )
}
export function quickCard(s, now) {
  const t = quick(s, now)
  return `<section class="tip"><div class="inline"><span class="yellow">${icon('zap', 18)}</span><h3>Есть 15 минут?</h3></div>
   ${
     t
       ? `<p>${esc(t.title)}</p><div class="caption">${dot(t.p)}<span class="cut">${esc(t.p.title)}</span><i></i>${duration(t.min)}</div>
    <button class="plain blue" data-act="timer" ${idAttr(t)} data-project="${t.p.id}">${icon('play', 15)} Начать</button>`
       : `<p class="muted">Выберите дело или добавьте короткий шаг.</p>${button('quick', 'timer', 'Подобрать дело', 'plain blue')}`
   }</section>`
}
function widgets(s, now) {
  const n = idea(s, now)
  const last = s.history.find((h) => h.project && h.detail.includes('→'))
  return (
    (last
      ? `<button type="button" class="memory" data-act="history"><strong>${icon('history', 18)} Что изменилось</strong><span>${esc(last.title)}</span><small>${esc(last.detail)}</small></button>`
      : '') +
    (n
      ? `<button type="button" class="memory" data-act="note" ${idAttr(n)}><strong>${icon('lightbulb', 18)} Вспомнить идею</strong><span>${esc(n.body)}</span><small>${when(day(n.at), day(now))}${icon('arrow-up-right', 15)}</small></button>`
      : '')
  )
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
export function render(s, v, now) {
  const today = day(now),
    tasks = allTasks(s),
    current = tasks.filter((t) => day(t.start) === v.date),
    what = v.page
  const list = what === 'projects' ? s.projects : s.notes
  const head = heading(what, v.date, today)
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
  const sidebar = nav(s, what, today, tasks)
  const content =
    what === 'today'
      ? `
    ${hero(current)}
    ${strip(v.date, tasks, today)}
    <form id="capture" class="capture">${icon('sparkles', 21)}<textarea name="message" rows="1" maxlength="6000" aria-label="Сообщение" placeholder="Вставьте сообщение или запишите мысль…"></textarea>
      ${ib('voice', 'mic', 'Записать голосом')}<button type="submit" class="send" title="Разобрать сообщение" aria-label="Разобрать сообщение">${icon('arrow-up', 20)}</button></form>
    <div class="across sectionhead"><h2>Расписание</h2><div class="inline">${button('filter', 'list-filter', v.hide ? 'Открытые' : 'Все дела', 'filter', 'aria-pressed="' + !!v.hide + '"')}${ib('dayMenu', 'ellipsis', 'Меню дня')}</div></div>
    <div class="tasks ${v.hide ? 'hide-done' : ''}">${timeline(s, current, v.date)}${current.length && current.every((t) => t.done) ? '<div class="all-done">' + empty('check-check', 'Все дела выполнены', 'Готовые дела сейчас скрыты.', 'filter', 'Показать все') + '</div>' : ''}</div>
    ${button('atDate', 'plus', 'Добавить дело', 'free', 'data-date="' + v.date + '"')}`
      : what === 'week'
        ? week(s, tasks, v.date, today)
        : what === 'history'
          ? s.history
              .map(
                (h) =>
                  `<article class="change"><small>${when(h.at, today)}</small><strong>${esc(h.title)}</strong><div>${esc(h.detail)}</div></article>`,
              )
              .join('') ||
            empty('history', 'Изменений пока нет', 'Здесь появятся переносы и выполненные дела.')
          : `<div class="across pagebar">${what === 'projects' ? button('newProject', 'plus', 'Новый проект', 'secondary') : button('newNote', 'plus', 'Новая заметка', 'secondary')}${what === 'projects' ? ib('export', 'calendar-arrow-down', 'Экспорт в календарь') : ''}</div><div class="tiles">${list.map((x) => (what === 'projects' ? projectTile(x, today) : noteTile(x, today))).join('')}</div>${list.length ? '' : empty(what === 'projects' ? 'layers' : 'notebook', 'Здесь пока пусто', what === 'projects' ? 'Создайте проект из списка дел.' : 'Сохраните мысль, чтобы вернуться к ней позже.', '')}`
  return `${sidebar}<main id="main" tabindex="-1">${head}
  ${s.inbox.length ? row('inbox', 'inbox', 'Входящие из Telegram · ' + s.inbox.length) : ''}
  ${missed}<div id="timer"></div><div class="spread"><div class="primaryarea">${content}</div>
  <aside class="rail">${miniCal(v, tasks, today, s.blocks)}${quickCard(s, now)}${widgets(s, now)}</aside></div>
  <div class="mobilemore">${button('history', 'history', 'Изменения')}${s.projects.some((p) => p.example) || s.notes.some((n) => n.example) ? button('samples', 'circle-x', 'Убрать примеры') : button('install', 'download', 'Установить')}</div>
 </main>`
}
