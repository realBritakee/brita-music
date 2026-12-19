// The list of file types a download can be saved as: videos first, then songs.
import type { DownloadFormat } from '../../shared/types'
import { FORMATS, isFormat } from '../../shared/formats'

const MIXED = ''

interface FormatSelectProps {
  /** The chosen format; null while the entries it stands for have different ones. */
  value: DownloadFormat | null
  label: string
  onPick: (format: DownloadFormat) => void
  className?: string
}

export function FormatSelect({ value, label, onPick, className = '' }: FormatSelectProps) {
  const group = (kind: 'video' | 'audio') => FORMATS.filter((choice) => choice.kind === kind).map((choice) => (
    <option key={choice.format} value={choice.format}>{choice.label}</option>
  ))
  return (
    <select
      className={`format-select ${className}`.trim()}
      aria-label={label}
      title={label}
      value={value ?? MIXED}
      onChange={(event) => { if (isFormat(event.target.value)) onPick(event.target.value) }}
    >
      {value === null && <option value={MIXED} disabled>Mixed</option>}
      <optgroup label="Video">{group('video')}</optgroup>
      <optgroup label="Song">{group('audio')}</optgroup>
    </select>
  )
}
