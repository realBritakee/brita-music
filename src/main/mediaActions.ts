import type { MediaAction, PlaylistAction } from '../shared/types.ts'
import { isFormat } from '../shared/formats.ts'

/** Reads a request of the download menu; null when it is not usable. */
export function sanitizeMediaAction(value: unknown): MediaAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, id, name, format } = value as Record<string, unknown>
  if (type === 'clear' || type === 'collect-all') return { type }
  if (type === 'collect-page') return isFormat(format) ? { type, format } : { type }
  if (typeof id !== 'number' || !Number.isInteger(id)) return null
  if (type === 'collect' || type === 'copy') return { type, id }
  return type === 'rename' && typeof name === 'string' ? { type, id, name } : null
}

/** Reads what the download menu asks for the whole shown playlist; null when it is not usable. */
export function sanitizePlaylistAction(value: unknown): PlaylistAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, format } = value as Record<string, unknown>
  return (type === 'download' || type === 'collect') && isFormat(format) ? { type, format } : null
}
