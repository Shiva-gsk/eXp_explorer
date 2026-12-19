import type { LiveLog } from './types'

/** Oldest lines fall off the event stream beyond this length. */
export const MAX_LOG_LINES = 48
/** Sparkline history: 150 ticks at 20 fps = 7.5 s of visible trace. */
export const HISTORY_LENGTH = 150

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

/** Frame-rate independent exponential approach toward a target. */
export const approach = (current: number, target: number, ratePerSecond: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-ratePerSecond * dt))

/** Prepend a log line, keeping ids monotonic and the stream bounded. */
export function emit(log: LiveLog[], t: number, line: Omit<LiveLog, 'id' | 't'>): LiveLog[] {
  const entry: LiveLog = {
    id: log.length > 0 ? log[0].id + 1 : 1,
    t: `${t.toFixed(2)}s`,
    ...line,
  }
  return [entry, ...log].slice(0, MAX_LOG_LINES)
}

/** Append one history sample without mutating the previous array. */
export function sample(history: number[], value: number): number[] {
  const next = history.length >= HISTORY_LENGTH ? history.slice(1) : history.slice()
  next.push(Number.isFinite(value) ? value : 0)
  return next
}
