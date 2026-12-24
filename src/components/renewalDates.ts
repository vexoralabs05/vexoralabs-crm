const DAY_MS = 86_400_000
export type RenewalBucket = 'overdue' | 'today' | '1' | '2' | '3'
export type RenewalRow = { expiry_date: string; status: string }
export const RENEWAL_BUCKETS: { id: RenewalBucket; label: string }[] = [
  { id: 'overdue', label: 'Overdue' }, { id: 'today', label: 'Due today' },
  { id: '1', label: 'In 1 day' }, { id: '2', label: 'In 2 days' }, { id: '3', label: 'In 3 days' },
]
export function colomboDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}
function dayNumber(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN
  const time = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return NaN
  return time / DAY_MS
}
export function businessDay(value?: string) { return value && Number.isFinite(dayNumber(value)) ? value : colomboDate() }
export function daysToExpiry(expiry: string, today: string) { return dayNumber(expiry) - dayNumber(today) }
export function calendarDay(date: string, delta: number) { return new Date((dayNumber(date) + delta) * DAY_MS).toISOString().slice(0, 10) }
export function monthBounds(today: string) {
  const [year, month] = today.split('-').map(Number)
  const first = (offset: number) => new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10)
  return { previousStart: first(-1), currentStart: first(0), nextStart: first(1) }
}
export function renewalBucket(row: RenewalRow, today: string): RenewalBucket | null {
  const status = row.status.trim().toUpperCase()
  const days = daysToExpiry(row.expiry_date, today)
  if (!Number.isFinite(days)) return null
  if (days < 0 && ['ACTIVE','EXPIRED'].includes(status)) return 'overdue'
  if (status !== 'ACTIVE') return null
  if (days === 0) return 'today'
  return days === 1 || days === 2 || days === 3 ? String(days) as RenewalBucket : null
}
export function renewalCounts(rows: RenewalRow[], today: string) {
  const counts: Record<RenewalBucket, number> = { overdue: 0, today: 0, '1': 0, '2': 0, '3': 0 }
  rows.forEach(row => { const bucket = renewalBucket(row, today); if (bucket) counts[bucket]++ })
  return counts
}
export function isRetentionCandidate(row: RenewalRow, today: string) {
  return ['EXPIRED', 'INACTIVE'].includes(row.status.trim().toUpperCase()) &&
    Number.isFinite(dayNumber(row.expiry_date)) && row.expiry_date < monthBounds(today).previousStart
}
export function renewalText(row: RenewalRow, today: string) {
  const bucket = renewalBucket(row, today)
  const days = daysToExpiry(row.expiry_date, today)
  if (bucket === 'overdue') return `Overdue by ${Math.abs(days)} day${days === -1 ? '' : 's'}`
  if (bucket === 'today') return 'Expires today'
  if (bucket) return `Expires in ${days} day${days === 1 ? '' : 's'}`
  if (row.status.trim().toUpperCase() === 'ACTIVE' && Number.isFinite(days)) return `${days} days remaining`
  return row.status || 'Unknown'
}
export function displayDate(date: string) {
  return Number.isFinite(dayNumber(date)) ? new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z')) : 'Unknown date'
}
export function displayMonth(date: string) {
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'))
}
// Provider's date is a calendar date, not a UTC-converted local timestamp.
export function providerExpiryDate(value: string) {
  const clean = value.trim()
  if (Number.isFinite(dayNumber(clean))) return clean
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const dayFirst = clean.match(/^(\d{1,2})[\s-]+([a-z]{3,9})[\s-]+(\d{4})$/i)
  const monthFirst = clean.match(/^([a-z]{3,9})[\s-]+(\d{1,2}),?[\s-]+(\d{4})$/i)
  const day = dayFirst?.[1] ?? monthFirst?.[2]
  const month = dayFirst?.[2] ?? monthFirst?.[1]
  const year = dayFirst?.[3] ?? monthFirst?.[3]
  if (!day || !month || !year) return ''
  const monthIndex = months.indexOf(month.slice(0, 3).toLowerCase())
  if (monthIndex < 0) return ''
  const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${day.padStart(2, '0')}`
  return Number.isFinite(dayNumber(iso)) ? iso : ''
}
