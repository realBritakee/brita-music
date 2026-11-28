import type { MediaAction } from '../shared/types.ts'

/** Reads a request of the download menu; null when it is not usable. */
export function sanitizeMediaAction(value: unknown): MediaAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, id, name } = value as Record<string, unknown>
  if (type === 'clear' || type === 'download-all') return { type }
  if (typeof id !== 'number' || !Number.isInteger(id)) return null
  if (type === 'download' || type === 'copy') return { type, id }
  return type === 'rename' && typeof name === 'string' ? { type, id, name } : null
}
