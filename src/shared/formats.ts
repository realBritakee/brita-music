// The file types a download can be saved as, in the order the format lists show them.
import type { DownloadFormat, DownloadKind, StreamKind } from './types.ts'

export interface FormatChoice {
  format: DownloadFormat
  kind: DownloadKind
  /** The short name in the lists, such as `MP3`. */
  label: string
}

export const FORMATS: readonly FormatChoice[] = [
  { format: 'mp4', kind: 'video', label: 'MP4' },
  { format: 'mkv', kind: 'video', label: 'MKV' },
  { format: 'webm', kind: 'video', label: 'WebM' },
  { format: 'm4a', kind: 'audio', label: 'M4A' },
  { format: 'mp3', kind: 'audio', label: 'MP3' },
  { format: 'opus', kind: 'audio', label: 'OPUS' },
  { format: 'ogg', kind: 'audio', label: 'OGG' },
]

/** What a new download is saved as when nothing else was chosen: the song as it is on YouTube, without converting. */
export const DEFAULT_FORMAT: DownloadFormat = 'm4a'

export function isFormat(value: unknown): value is DownloadFormat {
  return FORMATS.some((choice) => choice.format === value)
}

export function kindOf(format: DownloadFormat): DownloadKind {
  return FORMATS.find((choice) => choice.format === format)?.kind ?? 'audio'
}

/** `MP3 song` or `MP4 video`, for the lines under an entry. */
export function formatName(format: DownloadFormat): string {
  const choice = FORMATS.find((item) => item.format === format)
  if (choice === undefined) return 'Song'
  return `${choice.label} ${choice.kind === 'video' ? 'video' : 'song'}`
}

/** The format a saved file has, by its ending; null for an ending that is not one of the formats. */
export function formatOfFile(file: string): DownloadFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase() ?? ''
  return isFormat(ext) ? ext : null
}

/** The type of a media file found in the Browser, as the menu and the collector show it: `MP4`, or `HLS stream`. */
export function foundTypeName(ext: string, stream?: StreamKind): string {
  if (stream === 'hls') return 'HLS stream'
  if (stream === 'dash') return 'DASH stream'
  return ext.toUpperCase()
}

/** Only M4A is saved as YouTube sends it; every other format is joined or converted by ffmpeg. */
export function needsFfmpeg(format: DownloadFormat): boolean {
  return format !== 'm4a'
}
