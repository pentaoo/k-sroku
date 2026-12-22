// Wall-clock minutes in the user's selected time zone. The public PWA follows the device.
const fmt = new Map()
export function local(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, date = new Date()) {
  if (!fmt.has(zone)) {
    fmt.set(
      zone,
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    )
  }
  return fmt.get(zone).format(date).replace(' ', 'T')
}
export const day = (s) => s.slice(0, 10)
export const hm = (s) => s.slice(11, 16)
export const pad = (n) => String(n).padStart(2, '0')
export const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(-2))
export const clock = (n) => pad(Math.floor(n / 60)) + ':' + pad(n % 60)
export const dateOf = (d) => new Date(day(d) + 'T12:00:00Z')
export function shift(d, n = 0) {
  const dt = dateOf(d)
  dt.setUTCDate(dt.getUTCDate() + n)
  return dt.toISOString().slice(0, 10)
}
export const weekDay = (d) => (dateOf(d).getUTCDay() + 6) % 7
export const monday = (d) => shift(d, -weekDay(d))
export const validDay = (d) =>
  typeof d === 'string' && /^20\d\d-\d\d-\d\d$/.test(d) && !isNaN(+dateOf(d)) && shift(d) === d
export const validTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
export const validMoment = (s) =>
  typeof s === 'string' && s.length === 16 && s[10] === 'T' && validDay(day(s)) && validTime(hm(s))
export const addMinutes = (start, n) =>
  new Date(Date.parse(start + ':00Z') + n * 60000).toISOString().slice(0, 16)
export const duration = (n) =>
  [n >= 60 ? Math.floor(n / 60) + ' ч' : '', n % 60 ? (n % 60) + ' мин' : '']
    .filter(Boolean)
    .join(' ') || '0 мин'
const labels = new Map()
export function ruDate(s, options = { day: 'numeric', month: 'long' }) {
  const key = JSON.stringify(options)
  if (!fmt.has(key)) fmt.set(key, new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', ...options }))
  const id = day(s) + key
  if (!labels.has(id)) {
    if (labels.size >= 800) labels.clear()
    labels.set(id, fmt.get(key).format(dateOf(s)))
  }
  return labels.get(id)
}
export function when(s, today) {
  const d = day(s)
  return (
    (d === today
      ? 'Сегодня'
      : d === shift(today, 1)
        ? 'Завтра'
        : d === shift(today, -1)
          ? 'Вчера'
          : ruDate(d)) + (s.length > 10 ? ', ' + hm(s) : '')
  )
}
export const plural = (n, one, few, many) =>
  n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many
export const uid = () => crypto.randomUUID()
