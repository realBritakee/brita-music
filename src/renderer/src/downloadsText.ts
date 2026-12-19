// The words and numbers of the Downloads page. Plain functions, so they can be tested without a window.
import type { DownloadItem } from '../../shared/types.ts'
import { formatTime } from './time.ts'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

/** Whole percent of an entry; 100 only when it is done, null while the size is unknown. */
export function percentOfItem(item: DownloadItem): number | null {
  if (item.status === 'done') return 100
  if (item.received === null || item.total === null || item.total <= 0) return null
  return Math.min(99, Math.floor((item.received / item.total) * 100))
}

function amount(item: DownloadItem): string | null {
  if (item.received !== null && item.total !== null) return `${formatBytes(item.received)} of ${formatBytes(item.total)}`
  if (item.total !== null) return formatBytes(item.total)
  return item.received === null ? null : formatBytes(item.received)
}

/** The line under an entry's name: state, size, speed and time left, as far as they are known. */
export function itemText(item: DownloadItem): string {
  if (item.status === 'waiting') return item.message === null ? 'Waiting' : `Waiting · ${item.message}`
  if (item.status === 'failed') return `Failed. ${item.message ?? ''}`.trim()
  if (item.status === 'done') {
    // Music videos saved from YouTube go into their own playlist. (Found video files go to the Windows Videos folder; their line still says Downloads, as before.)
    const place = item.where ?? `the playlist ${item.kind === 'video' ? 'Music Videos' : 'Downloads'}`
    if (item.replaced) return item.total === null ? 'Done. The old file was replaced.' : `Done. ${formatBytes(item.total)} saved; the old file was replaced.`
    if (item.already) return `Done. It was in ${place} already.`
    return item.total === null ? `Done. Saved to ${place}.` : `Done. ${formatBytes(item.total)} saved to ${place}.`
  }
  const percent = percentOfItem(item)
  const parts = [
    'Downloading',
    amount(item),
    percent === null ? null : `${percent}%`,
    item.speed === null ? null : `${formatBytes(item.speed)}/s`,
    item.eta === null ? null : `${formatTime(item.eta)} left`,
  ]
  return parts.filter((part) => part !== null).join(' · ')
}

export interface Totals {
  running: number
  waiting: number
  /** Bytes per second of everything that runs; null while no speed is known. */
  speed: number | null
  percent: number | null
  /** Seconds until the running ones are done; null while a size or the speed is unknown. */
  left: number | null
}

export function totals(items: DownloadItem[]): Totals {
  const running = items.filter((item) => item.status === 'downloading')
  const waiting = items.filter((item) => item.status === 'waiting').length
  const speeds = running.flatMap((item) => (item.speed === null ? [] : [item.speed]))
  const speed = speeds.length === 0 ? null : speeds.reduce((sum, value) => sum + value, 0)
  const sized = running.flatMap((item) => (item.received === null || item.total === null ? [] : [{ received: item.received, total: item.total }]))
  const total = sized.reduce((sum, item) => sum + item.total, 0)
  const received = sized.reduce((sum, item) => sum + Math.min(item.received, item.total), 0)
  const known = running.length > 0 && sized.length === running.length && total > 0
  return {
    running: running.length,
    waiting,
    speed,
    percent: known ? Math.min(99, Math.floor((received / total) * 100)) : null,
    left: known && speed !== null && speed > 0 ? Math.ceil((total - received) / speed) : null,
  }
}

/** The total line at the top of the page. */
export function totalText(items: DownloadItem[]): string {
  const sum = totals(items)
  if (sum.running === 0 && sum.waiting === 0) return 'Nothing is downloading.'
  const parts = [
    `${sum.running} downloading`,
    sum.waiting === 0 ? null : `${sum.waiting} waiting`,
    sum.speed === null ? null : `${formatBytes(sum.speed)}/s`,
    sum.percent === null ? null : `${sum.percent}%`,
    sum.left === null ? null : `${formatTime(sum.left)} left`,
  ]
  return parts.filter((part) => part !== null).join(' · ')
}
