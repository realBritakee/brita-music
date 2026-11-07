import { createHash } from 'node:crypto'

/** The official release files of yt-dlp. "latest" always points at the newest release. */
export const RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
export const EXE_NAME = 'yt-dlp.exe'
export const SUMS_NAME = 'SHA2-256SUMS'

/** The helper is a program this app starts. It may only come from this address or from the test address of a development run. */
export function releaseUrl(file: string, base: string = RELEASE_BASE): string {
  return `${base.replace(/\/+$/, '')}/${file}`
}

/** The fingerprint (SHA-256) that a GNU-style checksum file lists for `file`, in lower case, or null. */
export function checksumFor(sums: string, file: string): string | null {
  for (const line of sums.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64}) [ *](.+?)\s*$/.exec(line)
    if (match !== null && match[2] === file) return match[1].toLowerCase()
  }
  return null
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

/** A downloaded file passes only if its fingerprint equals the published one. */
export function matchesChecksum(data: Uint8Array, expected: string | null): boolean {
  return expected !== null && sha256(data) === expected
}

/** What `yt-dlp --version` prints, for example "2026.03.17". Anything else is not a version. */
export function parseVersion(output: string): string | null {
  const first = output.split(/\r?\n/)[0]?.trim() ?? ''
  return /^[0-9A-Za-z._+-]{1,40}$/.test(first) ? first : null
}

/** A starting point is at least a plausible Windows program: the file begins with "MZ". */
export function looksLikeProgram(data: Uint8Array): boolean {
  return data.length > 1024 && data[0] === 0x4d && data[1] === 0x5a
}

export type { DownloaderState } from '../shared/types.ts'

export const MESSAGES = {
  offline: 'The downloader could not be fetched. Check your internet connection and try again.',
  wrongChecksum: 'The downloaded file does not match its published fingerprint, so it was thrown away. Try again later.',
  notAProgram: 'The downloaded file is not a program, so it was thrown away.',
  noVersion: 'The downloader was saved but did not report a version, so it was removed.',
  updateFailed: 'The downloader could not be updated. Check your internet connection and try again.',
} as const
