// Rules for the ffmpeg helper. Plain functions, so they can be tested without Electron or the real program.
export type { FfmpegState } from '../shared/types.ts'

/** The official Windows builds that yt-dlp's own project publishes. "latest" is a fixed release name that is replaced daily. */
export const FFMPEG_BASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest'
export const FFMPEG_ZIP = 'ffmpeg-master-latest-win64-gpl.zip'
export const FFMPEG_SUMS = 'checksums.sha256'
export const FFMPEG_EXE = 'ffmpeg.exe'
/** The one file taken out of the zip, whatever the build's top folder is called. */
export const ZIP_PATTERN = '*/bin/ffmpeg.exe'

export function ffmpegUrl(file: string, base: string = FFMPEG_BASE): string {
  return `${base.replace(/\/+$/, '')}/${file}`
}

/** What `ffmpeg -version` prints first, for example "ffmpeg version N-123456-gabcdef Copyright ...". Anything else is not ffmpeg. */
export function parseFfmpegVersion(output: string): string | null {
  const match = /^ffmpeg version (\S{1,60})/.exec(output.split(/\r?\n/)[0]?.trim() ?? '')
  return match === null ? null : match[1]
}

export const FFMPEG_MESSAGES = {
  offline: 'ffmpeg could not be fetched. Check your internet connection and try again.',
  wrongChecksum: 'The downloaded ffmpeg does not match its published fingerprint, so it was thrown away. Try again later.',
  noExtract: 'ffmpeg was downloaded but could not be unpacked, so it was thrown away.',
  noVersion: 'ffmpeg was saved but did not report a version, so it was removed.',
  broken: 'The saved ffmpeg does not start. Get it again.',
} as const
