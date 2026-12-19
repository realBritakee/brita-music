// The words of the link collector page. Plain functions, so they can be tested without a window.
import type { CollectorEntry } from '../../shared/types.ts'
import { formatTime } from './time.ts'

/** The line under an entry's title: its length and what it is saved as, or why it waits. */
export function entryInfo(entry: CollectorEntry): string {
  const kind = entry.kind === 'video' ? 'Music video (MP4)' : 'Song (M4A)'
  if (entry.state === 'reading') return entry.message ?? `Reading title and length · ${kind}`
  const parts = [entry.duration === null ? null : formatTime(entry.duration), kind, entry.state === 'problem' ? entry.message : null]
  return parts.filter((part) => part !== null).join(' · ')
}

/** The line at the top of the page. */
export function collectorTotal(entries: CollectorEntry[]): string {
  if (entries.length === 0) return 'Links wait here until you start them.'
  const videos = entries.filter((entry) => entry.kind === 'video').length
  const reading = entries.filter((entry) => entry.state === 'reading').length
  const parts = [
    entries.length === 1 ? '1 link' : `${entries.length} links`,
    `${entries.length - videos} as songs`,
    `${videos} as videos`,
    reading === 0 ? null : `${reading} being read`,
  ]
  return parts.filter((part) => part !== null).join(' · ')
}
