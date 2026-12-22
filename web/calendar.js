import { addMinutes } from './time.js'

const escape = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&')
const stamp = (s) => s.replace(/[-:]/g, '') + '00'
function fold(line) {
  let bytes = 0,
    out = ''
  for (const ch of line) {
    const len = ch.codePointAt(0)
    const size = len < 128 ? 1 : len < 2048 ? 2 : len < 65536 ? 3 : 4
    if (bytes + size > 75) {
      out += '\r\n '
      bytes = 1
    }
    bytes += size
    out += ch
  }
  return out
}
export function calendar(state, only) {
  const rows = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//K Sroku//Planner//RU', 'CALSCALE:GREGORIAN']
  const dt = stamp(new Date().toISOString().slice(0, 16)) + 'Z'
  for (const p of state.projects) {
    if (only && p.id !== only) continue
    for (const t of p.tasks) {
      if (t.done) continue
      rows.push(
        'BEGIN:VEVENT',
        'UID:' + p.id + '.' + t.id + '@k-sroku',
        'SEQUENCE:' + state.rev,
        'DTSTAMP:' + dt,
        'DTSTART:' + stamp(t.start),
        'DTEND:' + stamp(addMinutes(t.start, t.min)),
        'SUMMARY:' + escape(t.title),
        'DESCRIPTION:' + escape(p.title + ' · до ' + p.due.replace('T', ' ')),
        'END:VEVENT',
      )
    }
  }
  if (rows.length === 4) throw new Error('Нет открытых дел для календаря.')
  return [...rows, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
