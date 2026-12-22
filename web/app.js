import { day, shift, when, hm, minutes, clock, duration, uid, pad } from './time.js'
import { load, submit, remote, info, now, request } from './storage.js'
import { parseInput } from './intake.js'
import {
  preview,
  quick,
  allTasks,
  idea,
  validate,
  examples,
  adaptToEvent,
  stripExamples,
} from './model.js'
import { calendar } from './calendar.js'
import {
  esc,
  icon,
  ib,
  button,
  row,
  dot,
  render,
  miniCal,
  projectTile,
  noteTile,
  taskRow,
  freeLabel,
  taskCount,
  idAttr,
  dateTitle,
} from './view.js'
import { voice } from './voice.js'

const $ = (q, root = document) => root.querySelector(q)
const app = $('#app'),
  dialog = $('#modal')
let s,
  v = { page: 'today', date: day(now()), month: null, hide: true },
  pending = false,
  installPrompt
let draft,
  parsed,
  inbox,
  warning = '',
  timer,
  dirty = false,
  lastFocus,
  refreshNeeded = false
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ks-updates') : null
const project = (id) => s.projects.find((p) => p.id === id)
const note = (id) => s.notes.find((p) => p.id === id)
const hasExamples = () => s.projects.some((p) => p.example) || s.notes.some((n) => n.example)
const clearUI = () =>
  hasExamples()
    ? '<label class="tick"><input name="remove" type="checkbox" checked> Убрать примеры при сохранении</label>'
    : ''
const textField = (title, name, value = '', attrs = '') =>
  `<label>${title}<input name="${name}" value="${esc(value)}" ${attrs}></label>`
const footer = (title, before = '', id = 'save') =>
  `<footer>${before}<button class="primary" id="${id}" type="submit">${title}</button></footer>`
const err = '<div class="error" role="alert" hidden></div>'
const template =
  'Сайт журнала:\n– Сверстать статью 30 мин\n– Доделать обложку 45 мин\n– Собрать стайлгайд 20 мин\nСдать завтра до 17:00'
const blank = () => ({ id: uid(), title: '', min: 30, done: false })
const textError = (e) =>
  e.name === 'AbortError' || e.name === 'TimeoutError'
    ? 'Слишком долго нет ответа. Попробуйте ещё раз.'
    : e instanceof TypeError
      ? 'Нет связи или данные недоступны. Обновите страницу.'
      : e.message
function notice(message) {
  const el = $('#status')
  el.textContent = message
  clearTimeout(notice.hide)
  notice.hide = setTimeout(() => {
    el.textContent = ''
  }, 3300)
}
function fail(e) {
  const el = dialog.open && $('.error', dialog)
  if (!el) return notice(textError(e))
  el.hidden = false
  el.textContent = textError(e)
  if (e.status === 409) el.insertAdjacentHTML('beforeend', button('refresh', 'refresh-cw', 'Обновить'))
  el.scrollIntoView({ block: 'nearest' })
}
function paint() {
  app.innerHTML = render(s, v, now(), info)
  tick()
}
function go(page, date = day(now())) {
  close()
  v = { page, date, month: null, hide: v.hide }
  paint()
  window.scrollTo(0, 0)
}
function show(heading, body, focus, form = '') {
  if (!dialog.open) lastFocus = document.activeElement
  dialog.innerHTML = `<div class="sheet"><div class="across sheethead"><h2 id="heading">${esc(heading)}</h2>${ib('close', 'x', 'Закрыть')}</div>
   ${form ? '<form id="' + form + '">' : ''}${body}${err}${form ? '</form>' : ''}</div>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  ;(focus ? $(focus, dialog) : $('.sheethead button', dialog))?.focus({ preventScroll: true })
}
function close() {
  dirty = false
  if (dialog.open) dialog.close()
  voice.cancel()
  dialog.innerHTML = ''
  lastFocus?.focus?.({ preventScroll: true })
  lastFocus = null
  draft = null
  parsed = null
  inbox = undefined
  warning = ''
  if (refreshNeeded) queueMicrotask(refresh)
}
async function commit(cmd, message, after) {
  if (pending) return
  pending = true
  if (inbox && ['plan', 'note', 'block'].includes(cmd.type)) cmd.inbox = inbox
  dialog.setAttribute('aria-busy', 'true')
  try {
    s = await submit(cmd, s.rev)
    channel?.postMessage(s.rev)
    close()
    if (after) after()
    else paint()
    notice(message)
  } catch (e) {
    fail(e)
  } finally {
    pending = false
    dialog.removeAttribute('aria-busy')
  }
}
function download(name, body, mime) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function exportICS(id) {
  download('k-sroku.ics', calendar(s, id), 'text/calendar;charset=utf-8')
  notice('Скачан снимок открытых дел для календаря')
}
function add(value = '') {
  parsed = null
  draft = null
  show(
    inbox ? 'Из Telegram' : 'Новое дело',
    `<label class="compose"><textarea name="source" aria-label="Сообщение или список дел" rows="4" required maxlength="6000" placeholder="Например, отправить макет завтра до 17:00">${esc(value)}</textarea></label>
     <div class="across">${inbox ? button('newNote', 'notebook', 'В заметки', 'plain blue') : button('example', 'sparkles', 'Вставить пример', 'plain blue')}${ib('voice', 'mic', 'Записать голосом')}</div>
     ${footer('Разобрать')}
     <details class="more"><summary>Другие варианты</summary>
       ${remote && info.ai ? row('ai', 'sparkles', 'Разобрать через Qwen') : ''}
       ${!inbox ? row('newNote', 'notebook', 'Записать заметку') : ''}
       ${row('newProject', 'layers', 'Создать проект')}
       ${row('newBlock', 'calendar-plus', 'Добавить событие')}
     </details>`,
    value ? null : 'textarea',
    'intake',
  )
}
function startDraft(input, ai) {
  const value = input.trim()
  if (!value) return add()
  parsed = parseInput(value, s.inbox.find((x) => x.id === inbox)?.at || now(), s.projects, s.hours.to)
  if (ai) {
    if (['note', 'idea', 'plan'].includes(ai.kind) && !parsed.isUpdate) parsed.kind = ai.kind
    if (ai.title) parsed.title = ai.title
    if (ai.tasks?.length)
      parsed.tasks = ai.tasks.map((t) => ({ ...blank(), title: t.title, min: t.min }))
  }
  if (parsed.kind === 'idea' || parsed.kind === 'note') return openNote(null, parsed.body, parsed.kind)
  if (parsed.kind === 'block') return openBlock(null, parsed)
  warning = parsed.warning
  const same = s.projects.find((p) => p.source?.trim() === value)
  if (same) {
    if (!inbox) return openProject(same)
    const duplicate = inbox
    inbox = undefined
    return ask('Уже в плане', 'Убрать повторное сообщение из входящих?', 'Убрать', () =>
      commit({ type: 'remove', list: 'inbox', id: duplicate }, 'Убрано'),
    )
  }
  if (parsed.isUpdate && s.projects.length) {
    if (parsed.target) return transfer(parsed.target)
    return chooseProject()
  }
  draft = {
    id: uid(),
    title: parsed.title,
    tasks: parsed.tasks,
    due: parsed.due,
    source: value,
    flex: false,
    color: s.projects.filter((p) => !p.example).length % 6,
  }
  if (!parsed.actualDate && !warning)
    warning = 'В сообщении нет даты. Предлагаем завтра, срок можно изменить.'
  if (!parsed.actualTime && parsed.actualDate && !warning)
    warning = 'Час сдачи не указан. Проверьте предложенное время.'
  editor()
}
function chooseProject() {
  show(
    'Что переносим?',
    `<blockquote>${esc(parsed.source)}</blockquote><p>Выберите проект. Готовые дела сохранятся.</p>` +
      s.projects.map((p) => row('transfer', 'layers', p.title, '', idAttr(p))).join('') +
      button('newFromText', 'plus', 'Создать отдельный план', 'plain blue'),
  )
}
function transfer(id) {
  const p = project(id)
  draft = structuredClone(p)
  draft.due = (parsed.actualDate || day(p.due)) + 'T' + (parsed.actualTime || hm(p.due))
  draft.source = parsed.source
  editor()
}
function newProject(date) {
  const today = day(now())
  const d = date && date >= today && date + 'T' + s.hours.to > now() ? date : shift(today, 1)
  draft = {
    id: uid(),
    title: '',
    tasks: [blank()],
    earliest: date && date > today ? date : '',
    due: d + 'T' + s.hours.to,
    source: '',
    flex: false,
    color: s.projects.filter((p) => !p.example).length % 6,
  }
  editor(true)
}
function fields(t, i) {
  return t.done
    ? `<div class="readonly">${icon('check', 16)} ${esc(t.title)}<small>Готово</small></div>`
    : `<div class="editrow" data-task="${t.id}">
     <input aria-label="Дело ${i + 1}" value="${esc(t.title)}" name="job" maxlength="200" placeholder="Название дела" required>
     <input aria-label="Минуты для дела ${i + 1}" name="min" type="number" value="${t.min}" min="1" max="720" inputmode="numeric" required>
     ${ib('removeJob', 'x', 'Убрать дело ' + (i + 1), idAttr(t))}
    </div>`
}
function editor(focus = false) {
  const p = draft,
    old = project(p.id)
  const dateChange = old && p.due !== old.due
  show(
    old ? (dateChange ? 'Перенос срока' : 'Изменить план') : 'Проверить план',
    `
    ${p.source ? `<details><summary>Исходное сообщение</summary><blockquote>${esc(p.source)}</blockquote></details>` : ''}
    ${warning ? '<p class="warn">' + esc(warning) + '</p>' : ''}
    ${dateChange ? `<div class="info">Было ${when(old.due, day(now())).toLowerCase()}<br>Станет ${when(p.due, day(now())).toLowerCase()}</div>` : ''}
    <div class="pair">${textField('Срок', 'date', day(p.due), 'type="date" required')}${textField('До', 'time', hm(p.due), 'type="time" required')}</div>
    <div class="editlist"><div class="editrow titles"><span>Дела</span><span>Минуты</span></div>
      <div id="jobs">${p.tasks.map(fields).join('')}</div>${button('addJob', 'plus', 'Добавить дело', 'plain blue')}</div>
    <details class="more" ${p.earliest ? 'open' : ''}><summary>Настройки проекта</summary>
    ${textField('Проект', 'title', p.title, 'maxlength="90" placeholder="По умолчанию — первое дело"')}
    <fieldset class="colors"><legend>Цвет проекта</legend>${['Синий', 'Сиреневый', 'Оранжевый', 'Зелёный', 'Розовый', 'Бирюзовый'].map((n, i) => `<label class="c${i}" title="${n}"><input type="radio" aria-label="${n}" name="color" value="${i}" ${i === p.color ? 'checked' : ''}><span></span></label>`).join('')}</fieldset>
    <details class="startDay" ${p.earliest ? 'open' : ''}><summary>Когда можно начать</summary>${textField('Не раньше', 'earliest', p.earliest || '', 'type="date"')}</details>
    <label class="tick"><input type="checkbox" name="flex" ${p.flex ? 'checked' : ''}> Порядок можно менять</label>
</details>
    ${old ? '' : clearUI()}
    ${footer('Составить план', parsed ? button('backMessage', 'chevron-left', 'Сообщение') : button('cancel', '', 'Отмена'))}
   `,
    focus ? '[name="job"]' : null,
    'edit',
  )
  dirty = true
}
function readEditor() {
  const f = $('#edit')
  if (!f) return
  const a = new FormData(f)
  draft.title = a.get('title').trim()
  draft.color = +a.get('color')
  draft.earliest = a.get('earliest') || ''
  draft.due = a.get('date') + 'T' + a.get('time')
  draft.flex = a.has('flex')
  draft.clearExamples = a.has('remove')
  for (const el of f.querySelectorAll('[data-task]')) {
    const t = draft.tasks.find((t) => t.id === el.dataset.task)
    t.title = $('[name="job"]', el).value.trim()
    t.min = Number($('[name="min"]', el).value)
  }
}
function updateJobs() {
  const list = $('#jobs')
  list.innerHTML = draft.tasks.map(fields).join('')
  list.querySelector('[data-task]:last-child [name=job]')?.focus()
}
function review() {
  readEditor()
  if (!draft.title) draft.title = draft.tasks[0]?.title.slice(0, 90) || ''
  const output = preview(s, draft, now(), draft.clearExamples)
  if (output.error) {
    if (output.reordered) {
      $('#edit .more').open = true
      $('[name="flex"]').parentElement.classList.add('warn')
    }
    throw new Error(output.error)
  }
  const old = project(draft.id)
  draft.shown = output.tasks.map((t) => t.start).join()
  const planned = output.tasks.slice().sort((a, b) => a.start.localeCompare(b.start))
  show(
    old ? 'Новый план' : 'Ваш план',
    `
    <div class="summary"><h3>${dot(draft)} ${esc(draft.title)}</h3>
    <p>Срок · ${when(draft.due, day(now())).toLowerCase()} · ${duration(output.needed)} работы</p></div>
    ${output.reordered ? '<p class="info">Чтобы успеть, поменяли порядок дел. Проверьте его перед сохранением.</p>' : ''}
    ${planned.map((t) => `<div class="result ${t.done ? 'done' : ''}"><span>${esc(t.title)}</span><small>${t.done ? 'Выполнено' : when(day(t.start), day(now())) + ' · ' + freeLabel(t)}</small></div>`).join('')}
    <p class="hint">Рабочий день с ${s.hours.from} до ${s.hours.to} · Перерыв ${duration(s.hours.gap)}</p>
    ${footer(old ? 'Обновить план' : 'Сохранить план', button('editBack', 'chevron-left', 'Изменить'))}`,
    null,
    'confirm',
  )
}
function openProject(p) {
  if (!p) throw new Error('Проект не найден.')
  const completed = p.tasks.every((t) => t.done)
  show(
    p.title,
    `<div class="summary">${dot(p)} ${completed ? 'Готово' : 'Срок · ' + when(p.due, day(now())).toLowerCase()} · ${taskCount(p.tasks.length)}</div>
    ${p.tasks
      .slice()
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((t) => taskRow({ ...t, p }, true))
      .join('')}
    ${p.source ? '<details><summary>Исходное сообщение</summary><blockquote>' + esc(p.source) + '</blockquote></details>' : ''}
    <footer>${ib('removeProject', 'trash-2', 'Удалить проект', idAttr(p), 'ib danger')}${!completed ? ib('export', 'calendar-arrow-down', 'Экспорт в календарь', idAttr(p)) : ''}
    ${button('editProject', 'pencil', 'Изменить план', 'primary', idAttr(p))}</footer>`,
  )
}
function openNote(n, body = '', kind = 'note') {
  show(
    n ? 'Запись' : 'Новая запись',
    `
    <label>Тип<select name="kind"><option value="note">Заметка</option><option value="idea" ${(n?.kind || kind) === 'idea' ? 'selected' : ''}>Идея</option></select></label>
    <label>Текст<textarea name="body" rows="6" maxlength="6000" required>${esc(n?.body || body)}</textarea></label>
    <input type="hidden" name="id" value="${n?.id || uid()}">
    ${n ? '' : clearUI()}${footer('Сохранить', (n ? ib('removeNote', 'trash-2', 'Удалить запись', idAttr(n), 'ib danger') : '') + button('convert', 'calendar-plus', 'В план', 'plain blue'))}`,
    'textarea',
    'noteForm',
  )
}
let pendingEvent
function openBlock(b, input) {
  const from = b?.from || input?.actualTime || '12:00'
  const until = Math.min(1439, minutes(from) + (input?.tasks[0]?.min || 60))
  show(
    b ? 'Изменить событие' : 'Занятое время',
    `
    ${textField('Событие', 'title', b?.title || input?.tasks[0]?.title || '', 'placeholder="Например, Занятие" maxlength="200" required')}
    ${textField('Дата', 'date', b?.date || input?.actualDate || v.date, 'type="date" required ' + (b?.date === '' ? 'disabled' : ''))}
    <label class="tick"><input name="repeat" type="checkbox" ${b?.date === '' ? 'checked' : ''}> Каждый день</label>
    <div class="pair">${textField('С', 'from', from, 'type="time" required')}${textField('До', 'to', b?.to || clock(until), 'type="time" required')}</div>
    <input type="hidden" name="id" value="${b?.id || uid()}">
    <p class="hint">Планировщик оставит это время свободным от других дел.</p>
    ${b ? '' : clearUI()}${footer('Сохранить', b ? ib('removeBlock', 'trash-2', 'Удалить событие', idAttr(b), 'ib danger') : '')}`,
    '[name=title]',
    'blockForm',
  )
}
function settings() {
  show(
    'Настройки',
    `<div class="intro">${icon(remote ? 'database' : 'hard-drive')}<div><strong>${remote ? 'Личный сервер' : 'На этом устройстве'}</strong>
   <p class="hint">${remote ? 'Планы хранятся на компьютере с «К сроку».' : 'Данные хранятся в этом браузере. Сохраните копию перед очисткой данных сайта.'}</p></div></div>
   ${row('hours', 'clock', 'Рабочее время', '<small>' + s.hours.from + ' – ' + s.hours.to + '</small>')}
   ${row('blocks', 'calendar-clock', 'Занятое время')}
   ${row('export', 'calendar-arrow-down', 'Скачать календарь')}
   ${row('backup', 'download', 'Сохранить копию данных')}
   ${row('restore', 'upload', 'Загрузить копию')}
   ${row('connection', 'messages-square', 'Telegram и локальный ИИ')}
   ${info.harness ? '' : row('install', 'smartphone', 'Установить приложение')}
   ${hasExamples() ? row('samples', 'circle-x', 'Убрать примеры') : s.projects.length || s.notes.length || s.blocks.length ? '' : row('seed', 'sparkles', 'Загрузить пример дня')}
   ${row('clear', 'trash-2', 'Очистить данные')}
   <p class="hint">Часовой пояс · ${esc(info.zone)}<br>К сроку · ${VERSION}</p>`,
  )
}
function hours() {
  show(
    'Рабочее время',
    `<div class="pair">${textField('Начало', 'from', s.hours.from, 'type="time" required')}${textField('Конец', 'to', s.hours.to, 'type="time" required')}</div>
   <label>Перерыв между делами<select name="gap">${[0, 5, 10, 15, 30].map((n) => '<option value="' + n + '" ' + (s.hours.gap === n ? 'selected' : '') + '>' + duration(n) + '</option>').join('')}</select></label>
   <p class="hint">Учтём при следующем расчёте. Чтобы обновить текущий план, откройте проект и нажмите «Изменить план».</p>
   ${footer('Сохранить', button('settings', 'chevron-left', 'Настройки'))}`,
    null,
    'hoursForm',
  )
}
function blocks() {
  show(
    'Занятое время',
    `<p class="hint">Добавьте встречи и занятия, чтобы не планировать дела поверх них.</p>` +
      s.blocks
        .map((b) =>
          row(
            'block',
            'calendar-clock',
            b.title,
            '<small>' +
              (b.date ? dateTitle(b.date) : 'Каждый день') +
              ' · ' +
              b.from +
              '–' +
              b.to +
              '</small>',
            idAttr(b),
          ),
        )
        .join('') +
      '<footer>' +
      button('newBlock', 'plus', 'Новое событие', 'primary') +
      '</footer>',
  )
}
function getBackup() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.onchange = async () => {
    try {
      const file = input.files[0]
      if (!file) return
      if (file.size > 7000000) throw new Error('Размер копии превышает 7 МБ.')
      const value = validate(JSON.parse(await file.text()))
      ask(
        'Заменить данные?',
        'В копии проектов — ' +
          value.projects.length +
          ', заметок — ' +
          value.notes.length +
          '. Текущие записи будут заменены.',
        'Загрузить копию',
        () => commit({ type: 'restore', value }, 'Копия восстановлена', () => go('today')),
      )
    } catch {
      fail(new Error('Не удалось прочитать копию. Выберите JSON, сохранённый в «К сроку».'))
    }
  }
  input.click()
}
function connection() {
  if (info.harness)
    return show(
      'Харнес подключён',
      `<p>Перешлите сообщение в личный чат с Харнесом. Откройте «К сроку» и нажмите «Разобрать». В план попадёт только то, что вы сохраните.</p><p>Подходят текст, подпись к файлу и расшифрованное голосовое. Для синхронизации оставьте Mac включённым.</p><p>Qwen · ${info.ai ? 'доступна' : 'выключена'}<br>Whisper · ${info.voice ? 'доступен' : 'выключен'}</p>`,
    )
  const withServer = remote
    ? `<div class="info">Qwen · ${info.ai ? 'подключение настроено' : 'выключена'}<br>Whisper · ${info.voice ? 'подключение настроено' : 'выключен'}<br>Telegram · ${info.telegram ? 'бот настроен' : 'не подключён'}</div>`
    : ''
  show(
    'Telegram и локальный ИИ',
    `${withServer}
   <p>Веб-версия разбирает списки, даты и длительность прямо в браузере. Пришлите текст через «Поделиться» на совместимом устройстве или вставьте его вручную.</p>
   <p>На личном сервере можно подключить своего Telegram-бота, локальную модель Qwen и распознавание речи Whisper. Данные браузера можно перенести через резервную копию.</p>
   <a class="secondary" href="https://github.com/pentaoo/k-sroku#telegram" target="_blank" rel="noopener noreferrer">Как подключить ${icon('arrow-up-right', 17)}</a>`,
  )
}
function install() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone
  show(
    'Установить «К сроку»',
    standalone
      ? '<p>Приложение уже открыто с домашнего экрана.</p>'
      : `<div class="intro"><span class="mark"></span><div><strong>План всегда под рукой</strong><p class="hint">${remote ? 'Для доступа нужен запущенный личный сервер.' : 'Сохраните приложение на главный экран. После первого запуска оно доступно без сети.'}</p></div></div>
   ${installPrompt ? button('promptInstall', 'download', 'Установить', 'primary') : ''}
   <h3>iPhone и iPad</h3><p>Откройте страницу в Safari. Нажмите «Поделиться» → «На экран Домой» → «Добавить».</p>
   <h3>Android и компьютер</h3><p>Откройте меню Chrome или Edge и выберите «Установить приложение» или «Добавить на главный экран». В Safari на Mac выберите «Файл» → «Добавить в Dock».</p>
   <a class="secondary" href="https://github.com/pentaoo/k-sroku/releases/latest" target="_blank" rel="noopener noreferrer">Скачать файлы с GitHub ${icon('arrow-up-right', 17)}</a>`,
  )
}
function search(q = '') {
  const str = q.toLowerCase().trim()
  const includes = (t) => t.toLowerCase().includes(str)
  const items = s.projects
    .filter((p) => includes(p.title) || includes(p.source) || p.tasks.some((t) => includes(t.title)))
    .map((p) => projectTile(p, day(now())))
    .concat(s.notes.filter((n) => includes(n.body)).map((n) => noteTile(n, day(now()))))
    .concat(
      s.blocks
        .filter((b) => includes(b.title))
        .map((b) => row('block', 'calendar-clock', b.title, '', idAttr(b))),
    )
  $('#found').innerHTML =
    items.join('') || '<p class="hint">Ничего не найдено. Попробуйте другое слово.</p>'
}
function chooseDate() {
  show(
    'Выберите день',
    miniCal(v, allTasks(s), day(now()), s.blocks) + button('today', 'sun', 'Сегодня', 'plain blue'),
  )
}
function menuDay() {
  const saved = idea(s, now())
  show(
    'Меню',
    (s.inbox.length ? row('inbox', 'inbox', 'Из Telegram · ' + s.inbox.length) : '') +
      row('quick', 'timer', 'Есть 15 минут?') +
      row('newBlock', 'calendar-plus', 'Добавить событие') +
      (saved ? row('note', 'lightbulb', 'Вспомнить идею', '', idAttr(saved)) : '') +
      row('history', 'history', 'Изменения') +
      row('export', 'calendar-arrow-down', 'Скачать календарь') +
      row('settings', 'settings', 'Настройки') +
      (remote ? '' : row('install', 'download', 'Установить приложение')) +
      (hasExamples() ? row('samples', 'circle-x', 'Убрать примеры') : ''),
  )
}
let actionConfirm
function ask(title, text, label, fn) {
  actionConfirm = fn
  show(
    title,
    '<p>' +
      esc(text) +
      '</p><footer>' +
      button('cancel', '', 'Отмена') +
      button('accept', '', label, 'primary destructive') +
      '</footer>',
  )
}
function remove(list, id) {
  ask(
    'Удалить ' +
      { projects: 'проект', notes: 'запись', blocks: 'событие', inbox: 'сообщение' }[list] +
      '?',
    list === 'projects'
      ? 'Будут удалены все дела проекта и его история.'
      : 'Восстановить эту запись будет нельзя.',
    'Удалить',
    () => commit({ type: 'remove', list, id }, 'Удалено'),
  )
}
function taskMenu(p, t) {
  show(
    t.title,
    `<p class="hint">${esc(p.title)} · ${when(t.start, day(now()))} · ${duration(t.min)}</p>` +
      row(
        'toggle',
        'circle-check',
        t.done ? 'Вернуть в план' : 'Отметить готовым',
        '',
        idAttr(t) + ' data-project="' + p.id + '"',
      ) +
      (t.done
        ? ''
        : row('timer', 'timer', 'Начать таймер', '', idAttr(t) + ' data-project="' + p.id + '"')) +
      row('editProject', 'pencil', 'Изменить план', '', idAttr(p)) +
      row('project', 'layers', 'К проекту', '', idAttr(p)),
  )
}
function tick() {
  const el = $('#timer')
  if (!el || !s) return
  if (!timer) {
    el.replaceChildren()
    return
  }
  const item = project(timer.project)?.tasks.find((t) => t.id === timer.id)
  if (!item || item.done) return stopTimer()
  const left = Math.max(0, Math.ceil((timer.until - Date.now()) / 1000))
  if (!el.firstElementChild) {
    el.innerHTML = `<div class="focusbar">${icon('timer')}<span class="cut">${esc(item.title)}</span><strong></strong>${ib('toggle', 'check', 'Завершить дело', idAttr(item) + ' data-project="' + timer.project + '"')}${ib('stopTimer', 'x', 'Остановить таймер')}</div>`
  }
  $('strong', el).textContent = left ? pad(Math.floor(left / 60)) + ':' + pad(left % 60) : 'Время вышло'
}
function stopTimer() {
  timer = null
  sessionStorage.removeItem('ks-timer')
  tick()
}
function startTimer(p, t) {
  if (timer && timer.id !== t.id)
    return ask('Переключить таймер?', 'Текущий отсчёт остановится.', 'Переключить', () => {
      stopTimer()
      startTimer(p, t)
    })
  if (!timer) timer = { project: p.id, id: t.id, until: Date.now() + 60000 * t.min }
  sessionStorage.setItem('ks-timer', JSON.stringify(timer))
  close()
  tick()
  window.scrollTo(0, 0)
}
async function smart() {
  const value = $('[name=source]').value.trim()
  if (!value) return fail(new Error('Введите сообщение.'))
  const el = $('[data-act=ai]')
  el.disabled = true
  el.textContent = 'Qwen разбирает…'
  const watchdog = new AbortController()
  dialog.addEventListener('close', () => watchdog.abort(), { once: true })
  try {
    const answer = await request(
      'extract',
      { text: value },
      AbortSignal.any([watchdog.signal, AbortSignal.timeout(62000)]),
    )
    if (el.isConnected) startDraft(value, answer)
  } catch (e) {
    if (el.isConnected) {
      el.disabled = false
      el.textContent = 'Разобрать через Qwen'
      fail(new Error('Qwen не ответила. Кнопка «Разобрать» работает без модели.'))
    }
  }
}
function analyze(value) {
  if (!value.trim()) return add()
  if (remote && info.ai && value.length > 110 && !value.includes('\n')) {
    add(value)
    $('details.more', dialog).open = true
    return smart()
  }
  startDraft(value)
}
async function act(name, el) {
  const { id, project: pid, date } = el.dataset
  const p = project(pid || id),
    t = p?.tasks.find((t) => t.id === id)
  switch (name) {
    case 'today':
    case 'projects':
    case 'history':
    case 'notes':
      return go(name)
    case 'date':
      return go('today', date)
    case 'week':
      return go('week', v.date)
    case 'todayWeek':
      return go('week')
    case 'prev':
    case 'next':
      return go(v.page, shift(v.date, name === 'prev' ? -7 : 7))
    case 'calendar':
      v.month = null
      return chooseDate()
    case 'monthBack':
    case 'monthNext': {
      v.month = shift((v.month || v.date.slice(0, 7)) + '-01', name === 'monthBack' ? -1 : 32).slice(
        0,
        7,
      )
      chooseDate()
      $('[data-act=' + name + ']')?.focus({ preventScroll: true })
      return
    }
    case 'add':
      return add()
    case 'example':
      return add(template)
    case 'backMessage':
      return add(parsed?.source)
    case 'ai':
      return smart()
    case 'newProject':
      if ($('[name=source]')?.value.trim()) return startDraft($('[name=source]').value)
      return newProject(v.page === 'today' ? v.date : null)
    case 'atDate':
      return newProject(date)
    case 'newFromText':
      return startDraftNew()
    case 'transfer':
      return transfer(id)
    case 'editProject':
      draft = structuredClone(p)
      return editor()
    case 'editBack':
      editor()
      if ($('[name=remove]')) $('[name=remove]').checked = draft.clearExamples
      return
    case 'addJob':
      readEditor()
      if (draft.tasks.length >= 30) throw new Error('В одном проекте до 30 дел.')
      draft.tasks.push(blank())
      return updateJobs()
    case 'removeJob':
      readEditor()
      draft.tasks = draft.tasks.filter((t) => t.id !== id)
      if (!draft.tasks.length) draft.tasks.push(blank())
      return updateJobs()
    case 'filter': {
      v.hide = !v.hide
      paint()
      $('[data-act=filter]')?.focus({ preventScroll: true })
      return
    }
    case 'dayMenu':
      return menuDay()
    case 'project':
      return openProject(p)
    case 'actions':
      return taskMenu(p, t)
    case 'toggle': {
      const fromProject = dialog.open
      return commit({ type: 'toggle', project: pid, id }, t.done ? 'В плане' : 'Дело выполнено', () => {
        paint()
        if (fromProject) openProject(project(pid))
        else $('[data-act=toggle][data-id="' + id + '"]')?.focus({ preventScroll: true })
      })
    }
    case 'quick': {
      const a = [15, 30, 60].map((n) => quick(s, now(), n)).filter(Boolean)
      return show(
        'Свободное время',
        [...new Set(a.map((t) => t.id))]
          .map((id) => {
            const v = a.find((t) => t.id === id)
            return row(
              'timer',
              'play',
              v.title,
              '<small>' + duration(v.min) + '</small>',
              idAttr(v) + ' data-project="' + v.p.id + '"',
            )
          })
          .join('') ||
          '<p>Нет подходящих дел до часа. Добавьте короткий шаг.</p>' +
            button('newProject', 'plus', 'Добавить дело', 'secondary'),
      )
    }
    case 'timer':
      return startTimer(p, t)
    case 'stopTimer':
      return stopTimer()
    case 'newNote':
      return openNote(null, $('[name=source]')?.value || '')
    case 'note':
      return openNote(note(id))
    case 'convert': {
      const val = $('[name=body]').value.trim()
      if (!val) throw new Error('Введите текст записи.')
      return add(val)
    }
    case 'newBlock': {
      const source = $('[name=source]')?.value.trim()
      return openBlock(
        null,
        source
          ? parseInput(source, s.inbox.find((n) => n.id === inbox)?.at || now(), s.projects, s.hours.to)
          : undefined,
      )
    }
    case 'block':
      return openBlock(s.blocks.find((b) => b.id === id))
    case 'blocks':
      return blocks()
    case 'hours':
      return hours()
    case 'settings':
      return settings()
    case 'connection':
      return connection()
    case 'search':
      show(
        'Поиск',
        '<input type="search" id="query" aria-label="Поиск" placeholder="Проекты, дела, заметки"><div id="found"></div>',
        '#query',
      )
      return search()
    case 'backup':
      return download('k-sroku-' + day(now()) + '.json', JSON.stringify(s, null, 2), 'application/json')
    case 'restore':
      return getBackup()
    case 'export':
      return exportICS(id)
    case 'install':
      return install()
    case 'promptInstall':
      if (installPrompt) {
        await installPrompt.prompt()
        installPrompt = null
        close()
      }
      return
    case 'removeProject':
      return remove('projects', id)
    case 'removeNote':
      return remove('notes', id)
    case 'removeBlock':
      return remove('blocks', id)
    case 'removeInbox':
      return remove('inbox', id)
    case 'clear':
      return ask(
        'Очистить все данные?',
        'Исчезнут все планы, заметки, события и история. Сохраните копию в настройках, если они ещё нужны.',
        'Очистить',
        () => commit({ type: 'clear' }, 'Данные очищены', () => go('today')),
      )
    case 'seed':
      return commit(
        {
          type: 'restore',
          value: { ...examples(day(now())), hours: s.hours, history: s.history, inbox: s.inbox },
        },
        'Добавлены примеры',
        () => go('today'),
      )
    case 'samples':
      return ask(
        'Убрать примеры?',
        'Планы и заметки, которые вы добавили сами, останутся.',
        'Убрать',
        () => commit({ type: 'examples' }, 'Примеры убраны'),
      )
    case 'inbox':
      return show(
        'Входящие из Telegram',
        s.inbox
          .map(
            (n) =>
              '<div class="inline">' +
              row('parseMessage', 'mail', n.text.slice(0, 110), '', idAttr(n)) +
              ib('removeInbox', 'trash-2', 'Удалить', idAttr(n)) +
              '</div>',
          )
          .join(''),
      )
    case 'parseMessage':
      inbox = id
      try {
        return await analyze(s.inbox.find((n) => n.id === id).text)
      } catch (error) {
        if (!dialog.open) inbox = undefined
        throw error
      }
    case 'message':
      inbox = id
      return add(s.inbox.find((n) => n.id === id).text)
    case 'voice': {
      const prev = $('[name=source]')?.value || ''
      return voice.start(show, (text) => add([prev, text].filter(Boolean).join('\n')), fail)
    }
    case 'record':
      return voice.record()
    case 'finishVoice':
      return voice.stop()
    case 'accept':
      return actionConfirm()
    case 'cancel':
    case 'close':
      return close()
    case 'refresh':
      close()
      return refresh()
    case 'retry':
      return init()
  }
}
function startDraftNew() {
  draft = {
    id: uid(),
    title: parsed.title,
    tasks: parsed.tasks,
    due: parsed.due,
    source: parsed.source,
    flex: false,
    color: 0,
  }
  editor()
}
async function submitForm(f) {
  const data = new FormData(f),
    value = Object.fromEntries(data)
  switch (f.getAttribute('id')) {
    case 'intake':
      return startDraft(value.source)
    case 'edit':
      return review()
    case 'confirm': {
      const target = draft.tasks.find((t) => !t.done)
      const d = target
        ? draft.tasks.flatMap((t, i) => (t.done ? [] : [day(draft.shown.split(',')[i])])).sort()[0]
        : day(now())
      return commit(
        { type: 'plan', value: draft, shown: draft.shown, clearExamples: draft.clearExamples },
        'План сохранён',
        () => go('today', d),
      )
    }
    case 'noteForm':
      return commit({ type: 'note', value, clearExamples: data.has('remove') }, 'Запись сохранена', () =>
        go('notes'),
      )
    case 'hoursForm':
      return commit({ type: 'hours', value: { ...value, gap: +value.gap } }, 'Рабочее время обновлено')
    case 'moveForEvent':
      return commit(pendingEvent, 'Событие и планы сохранены', () =>
        go('today', pendingEvent.value.date || v.date),
      )
    case 'blockForm': {
      const { id, date, title, from, to } = value
      const block = { id, title: title.trim(), date: date || '', from, to }
      const clearExamples = data.has('remove')
      const proposal = adaptToEvent(clearExamples ? stripExamples(s) : s, block, now())
      pendingEvent = { type: 'block', value: block, clearExamples, signature: proposal.signature }
      if (!proposal.tasks.length)
        return commit(pendingEvent, 'Событие сохранено', () => go('today', date || v.date))
      show(
        'Освободить время?',
        `<p>Встреча «${esc(title)}» пересекается с планом. Предлагаем перенести дела до прежнего срока.</p>
        ${proposal.tasks.map((t) => `<div class="result"><span>${esc(t.title)}</span><small>${when(t.was, day(now()))}<br>→ ${when(t.start, day(now()))}</small></div>`).join('')}
        ${footer('Принять изменения', button('cancel', '', 'Отмена'))}`,
        null,
        'moveForEvent',
      )
    }
  }
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (!el || pending) return
  act(el.dataset.act, el).catch(fail)
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  if (!pending) submitForm(e.target).catch(fail)
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'query') search(e.target.value)
  if (e.target.name === 'repeat') $('[name=date]', dialog).disabled = e.target.checked
  if (dialog.open && e.target.id !== 'query') dirty = true
})
document.addEventListener('keydown', (e) => {
  if (e.isComposing || pending || !s) return
  if (e.key === 'Escape' && dialog.open) {
    e.preventDefault()
    close()
    return
  }
  if (e.key === 'Enter' && e.target.name === 'source' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    e.target.form.requestSubmit()
    return
  }
  if (dialog.open || e.target.closest('textarea,input,select')) return
  if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || e.key === '/') {
    e.preventDefault()
    $('[data-act=search]').click()
  }
})
dialog.addEventListener('cancel', (e) => {
  e.preventDefault()
  if (!pending) close()
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog && !dirty && !pending) {
    const rect = dialog.getBoundingClientRect()
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      close()
  }
})
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installPrompt = event
  if (dialog.open && $('#heading')?.textContent.includes('Установить')) install()
})
window.addEventListener('appinstalled', () => {
  installPrompt = null
  close()
  notice('Приложение установлено')
})
async function refresh() {
  if (pending || dialog.open) {
    refreshNeeded = true
    return
  }
  refreshNeeded = false
  try {
    const fresh = await load(s?.rev)
    if (!fresh) return
    if (pending || dialog.open) {
      refreshNeeded = true
      return
    }
    if (!s || s.rev < fresh.rev) {
      s = fresh
      paint()
    }
  } catch (e) {
    notice(textError(e))
  }
}
if (channel) channel.onmessage = () => refresh()
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh()
})
// Tell Telegram that the shell can show loading and error states, even if
// the private server is still waking up or the launch data has expired.
function ready() {
  try {
    if (location.hash.includes('tgWebApp')) {
      const origin = 'https://web.telegram.org'
      for (const eventType of ['web_app_ready', 'web_app_expand']) {
        if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(eventType, '{}')
        else if (window.external?.notify)
          window.external.notify(JSON.stringify({ eventType, eventData: {} }))
        else if (window.parent !== window)
          window.parent.postMessage(JSON.stringify({ eventType, eventData: {} }), origin)
      }
    }
  } catch {}
}
async function init() {
  try {
    s = await load().catch(async (error) => {
      if (!remote || !(error instanceof TypeError)) throw error
      await new Promise((resolve) => setTimeout(resolve, 900))
      return load()
    })
    timer = JSON.parse(sessionStorage.getItem('ks-timer') || 'null')
    v.date = day(now())
    paint()
    const q = new URLSearchParams(location.search),
      hData = new URLSearchParams(location.hash.slice(1))
    const message = (
      hData.get('shared') || [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n')
    ).slice(0, 6000)
    const h = location.hash
    if ((message || ['#add', '#notes', '#install'].includes(h)) && location.protocol !== 'file:')
      history.replaceState(null, '', location.pathname)
    if (message) add(message)
    else if (h === '#add') add()
    else if (h === '#notes') go('notes')
    else if (h === '#install') install()
    if (!remote && location.protocol !== 'file:' && 'serviceWorker' in navigator)
      navigator.serviceWorker
        .register('./sw.js')
        .catch(() => notice('Без сети приложение пока недоступно'))
  } catch (e) {
    console.error(e)
    app.innerHTML =
      '<div class="waiting" role="alert">' +
      esc(textError(e)) +
      ' ' +
      button('retry', 'refresh-cw', 'Повторить', 'secondary') +
      '</div>'
  }
}
setInterval(() => {
  if (timer) tick()
}, 1000)
let lastDay = day(now())
let refreshing = false
setInterval(
  () => {
    const d = day(now())
    if (!document.hidden && !dialog.open && !pending) {
      if (d !== lastDay && v.date === lastDay) {
        v.date = d
        if (s) paint()
      }
      lastDay = d
      if (remote && info.telegram && s && !refreshing) {
        refreshing = true
        refresh().finally(() => {
          refreshing = false
        })
      }
    }
  },
  remote ? 5000 : 30000,
)
ready()
init()
