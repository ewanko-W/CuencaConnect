/**
 * Time-of-day greeting on the resident Home ("Good Morning, Carl").
 * Uses the Manila clock, so it matches the town whatever the device's
 * time zone is.
 */
export type DayPeriod = 'morning' | 'afternoon' | 'evening'

export function manilaHour(now: Date = new Date()): number {
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' }).format(now)
  return Number(hour) % 24
}

/** Morning 4:00-11:59, afternoon 12:00-17:59, evening otherwise (Manila time). */
export function dayPeriod(now: Date = new Date()): DayPeriod {
  const hour = manilaHour(now)
  if (hour >= 4 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  return 'evening'
}
