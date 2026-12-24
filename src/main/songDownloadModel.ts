// Rules for saving a song with the downloader. Plain functions, so they can be tested without Electron or the helper.
import path from 'node:path'
import type { CollectorEntry, DownloadFormat, SeriesPlace, SongDownloadState } from '../shared/types.ts'
import { seasonFolder } from '../shared/episodeName.ts'
import { ownFolderName } from '../shared/folderName.ts'

export const DOWNLOADS_FOLDER = 'Downloads'
/** Where videos go inside Windows' Videos folder when no video folder was added (since 0.4). */
export const BRITA_VIDEOS = 'Brita Music'
/** Where music videos are saved, inside the first music folder, so they show up as a playlist. */
export const VIDEOS_FOLDER = 'Music Videos'

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])

/**
 * The one address the helper may be started with: a single YouTube video, rebuilt from its id, so playlist,
 * time and any other parameters of the page address never reach the helper. Null for anything else.
 */
export function videoLink(address: unknown): string | null {
  if (typeof address !== 'string') return null
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  let id: string | null = null
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null
  else if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === '/watch') id = url.searchParams.get('v')
    else id = /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1] ?? null
  }
  if (id === null || !VIDEO_ID.test(id)) return null
  return `https://www.youtube.com/watch?v=${id}`
}

const LIST_ID = /^[A-Za-z0-9_-]{12,64}$/
/** Lists that are not a fixed playlist: YouTube Mixes (endless, made per person) and the personal lists that need a sign-in. */
const NOT_A_PLAYLIST = /^(?:RD|WL$|LL$|LM$)/

/**
 * The one address a playlist is read from: rebuilt from its id, so nothing else of the page address reaches the helper.
 * A playlist page and a video opened inside a playlist both name it; a Mix or a personal list does not. Null otherwise.
 */
export function playlistLink(address: unknown): string | null {
  if (typeof address !== 'string') return null
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null
  if (url.pathname !== '/playlist' && url.pathname !== '/watch') return null
  const id = url.searchParams.get('list')
  if (id === null || !LIST_ID.test(id) || NOT_A_PLAYLIST.test(id)) return null
  return `https://www.youtube.com/playlist?list=${id}`
}

/** The id of a clean playlist address. */
export function playlistId(link: string): string {
  return new URL(link).searchParams.get('list') ?? ''
}


/** A playlist's title as a folder name Windows accepts: forbidden signs become spaces, at most 100 characters. */
export function folderNameFor(title: string | null): string {
  return ownFolderName(title) ?? 'YouTube playlist'
}

/** Where an entry with a folder of its own is saved: `home` is made inside `root`, which must be there. */
export interface OwnPlace {
  home: string
  root: string
  where: string
}

/** The folders an own folder can go into: the first music and video folder (null without one) and Windows' Videos folder. */
export interface OwnRoots {
  music: string | null
  videos: string | null
  windowsVideos: string
}

/**
 * Where entries saved into a folder of their own go (Step 6e): a video into `Downloads\<name>` of the first video
 * folder (Chris, 2026-12-24), without one into `Videos\Brita Music\<name>`; sound into `<first music folder>\<name>`,
 * which is then a playlist. Null for sound without a music folder.
 */
export function ownFolderPlace(kind: 'audio' | 'video', name: string, roots: OwnRoots): OwnPlace | null {
  if (kind === 'video' && roots.videos !== null) {
    const inside = path.join(DOWNLOADS_FOLDER, name)
    return { home: path.join(roots.videos, inside), root: roots.videos, where: videoFolderWhere(roots.videos, inside) }
  }
  if (kind === 'video') return { home: path.join(roots.windowsVideos, BRITA_VIDEOS, name), root: roots.windowsVideos, where: `the folder “Videos\\${BRITA_VIDEOS}\\${name}”` }
  if (roots.music === null) return null
  return { home: path.join(roots.music, name), root: roots.music, where: `the playlist “${name}”` }
}

/**
 * Where an episode named by "Fix names" goes (0.5.1): `Downloads\<show>\Season 01` of the first video folder, without
 * one `Videos\Brita Music\<show>\Season 01`.
 */
export function seriesPlace(series: SeriesPlace, roots: OwnRoots): OwnPlace {
  const inside = path.join(series.show, seasonFolder(series.season))
  if (roots.videos !== null) {
    const home = path.join(DOWNLOADS_FOLDER, inside)
    return { home: path.join(roots.videos, home), root: roots.videos, where: videoFolderWhere(roots.videos, home) }
  }
  return { home: path.join(roots.windowsVideos, BRITA_VIDEOS, inside), root: roots.windowsVideos, where: `the folder “Videos\\${BRITA_VIDEOS}\\${inside}”` }
}

/** The place an entry asks for: a folder of its own, else its season's folder. Null: the usual one. `missing` when it needs a music folder that is not there. */
export function askedPlace(entry: Pick<CollectorEntry, 'folder' | 'series'>, kind: 'audio' | 'video', roots: OwnRoots): OwnPlace | null | 'missing' {
  if (entry.folder !== undefined) return ownFolderPlace(kind, entry.folder, roots) ?? 'missing'
  return entry.series === undefined || kind !== 'video' ? null : seriesPlace(entry.series, roots)
}

/** The number in front of a playlist song's file name, so the app lists the songs in the playlist's order: `07 - `. */
export function placePrefix(position: number, total: number): string {
  const width = Math.max(2, String(Math.max(total, position)).length)
  return `${String(position).padStart(width, '0')} - `
}

export const PROGRESS_TAG = 'BRITA-PROGRESS'
export const TITLE_TAG = 'BRITA-TITLE'
export const FILE_TAG = 'BRITA-FILE'

/**
 * The helper's arguments (a list, never a shell string). One video only, the M4A audio stream YouTube offers (no
 * conversion, so no ffmpeg), Windows-safe file names, never overwriting, unfinished files in `temp` and the finished
 * file moved into `home`. Config files and the cache of the helper are ignored. The link comes last, after `--`.
 */
export function downloadArgs(home: string, temp: string, link: string, ffmpeg: string | null = null, prefix = ''): string[] {
  const cover = ffmpeg === null ? [] : [...COVER_ARGS, '--ffmpeg-location', ffmpeg]
  return baseArgs(home, temp, link, ['-f', 'bestaudio[ext=m4a]', ...cover], prefix)
}

/**
 * The video's thumbnail goes into the saved file as its cover. YouTube sends it as WebP, which M4A and MP4 cannot
 * hold, so ffmpeg turns it into JPEG first. Without ffmpeg a song is saved without a cover.
 */
export const COVER_ARGS = ['--embed-thumbnail', '--convert-thumbnails', 'jpg']

/**
 * Best picture up to 1080p, preferring H.264 (plays in every player) with M4A sound, joined into one MP4 by ffmpeg.
 * Falls back step by step: other codecs, other sound, then a ready-made single file up to 1080p. Never above 1080p.
 */
export const VIDEO_FORMAT =
  'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]'

/** The same fixed list for a music video: picture and sound as MP4. `ffmpeg` is the full path of the ffmpeg helper. */
export function videoDownloadArgs(home: string, temp: string, link: string, ffmpeg: string, prefix = ''): string[] {
  return baseArgs(home, temp, link, ['-f', VIDEO_FORMAT, '--merge-output-format', 'mp4', ...COVER_ARGS, '--ffmpeg-location', ffmpeg], prefix)
}

/**
 * The choice of streams and the converting for the formats beyond M4A and MP4 (checked with the real helper and ffmpeg
 * 2026-12-19). Songs are converted from the best sound (`-x`, quality 0 is the best). MKV gets no cover: embedding one
 * there needs ffprobe, which the app does not keep. WebM cannot hold a cover, and takes only WebM streams.
 */
const OTHER_FORMATS: Record<Exclude<DownloadFormat, 'm4a' | 'mp4'>, string[]> = {
  mp3: ['-f', 'bestaudio', '-x', '--audio-format', 'mp3', '--audio-quality', '0', ...COVER_ARGS],
  opus: ['-f', 'bestaudio[acodec=opus]/bestaudio', '-x', '--audio-format', 'opus', ...COVER_ARGS],
  ogg: ['-f', 'bestaudio', '-x', '--audio-format', 'vorbis', '--audio-quality', '0', ...COVER_ARGS],
  mkv: ['-f', 'bv*[height<=1080]+ba/b[height<=1080]', '--merge-output-format', 'mkv'],
  webm: ['-f', 'bv*[height<=1080][ext=webm]+ba[ext=webm]/b[height<=1080][ext=webm]', '--merge-output-format', 'webm'],
}

/** The helper's arguments for saving `link` as `format`. Every format but M4A needs `ffmpeg`; without it, M4A is saved. */
export function formatArgs(format: DownloadFormat, home: string, temp: string, link: string, ffmpeg: string | null, prefix = ''): string[] {
  if (ffmpeg === null || format === 'm4a') return downloadArgs(home, temp, link, ffmpeg, prefix)
  if (format === 'mp4') return videoDownloadArgs(home, temp, link, ffmpeg, prefix)
  return baseArgs(home, temp, link, [...OTHER_FORMATS[format], '--ffmpeg-location', ffmpeg], prefix)
}

/**
 * A stream in pieces (HLS, DASH) found in the Browser: the best picture up to 1080p with its sound, joined into one
 * MP4 by ffmpeg. It is named after its page (`name`, already safe for Windows), since the list's own title is a file
 * name like "master". The page's site goes along as referer, as the player sent it. The pieces are fetched one after
 * another, as a player does: Wikimedia Commons refused four at once ("HTTP Error 429", real run 2026-12-19).
 */
export function streamArgs(home: string, temp: string, link: string, ffmpeg: string, name: string, referer: string): string[] {
  const choice = ['-f', STREAM_FORMAT, '--merge-output-format', 'mp4', '--remux-video', 'mp4', '--referer', referer, '--ffmpeg-location', ffmpeg]
  // "%" starts a template field in the helper's file names; "%%" is a plain one.
  return baseArgs(home, temp, link, choice, '', `${name.replace(/%/g, '%%')}.%(ext)s`)
}

/** Picture and sound as separate pieces (DASH, most HLS), else one stream that holds both; up to 1080p when offered. */
export const STREAM_FORMAT = 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b'

/**
 * `prefix` is a playlist song's number (`07 - `); anything else is left out, so no template sign reaches the file name.
 * `output` replaces the file name the helper makes from the title.
 */
function baseArgs(home: string, temp: string, link: string, choice: string[], prefix: string, output?: string): string[] {
  const number = /^\d{2,4} - $/.test(prefix) ? prefix : ''
  return [
    '--ignore-config', '--no-playlist', '--no-warnings', '--no-cache-dir', '--no-mtime',
    // Without this the helper prints titles in the PC's old code page and umlauts or symbols arrive as "?" (proven on the real helper).
    '--encoding', 'utf-8',
    ...choice,
    '--windows-filenames', '--trim-filenames', '120',
    '--no-overwrites',
    '-P', `home:${home}`, '-P', `temp:${temp}`,
    '-o', output ?? `${number}%(title)s.%(ext)s`,
    '--newline', '--progress',
    '--progress-template', `download:${PROGRESS_TAG}|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s`,
    '--print', `before_dl:${TITLE_TAG}|%(title)s`,
    '--print', `after_move:${FILE_TAG}|%(filepath)s`,
    '--', link,
  ]
}

/** The same arguments, saving under the person's own name (safe for Windows) in place of the video's title; the number in front stays. */
export function withFileName(args: string[], prefix: string, name: string): string[] {
  const at = args.indexOf('-o') + 1
  return args.with(at, `${prefix}${name.replace(/%/g, '%%')}.%(ext)s`)
}

/** Sizes in bytes, `speed` in bytes per second, `eta` in seconds; null while the helper does not know. */
export interface Transfer {
  received: number | null
  total: number | null
  speed: number | null
  eta: number | null
}

export type OutputEvent =
  | { kind: 'title'; title: string }
  | ({ kind: 'progress'; finished: boolean } & Transfer)
  | { kind: 'file'; file: string }

function numberOrNull(text: string | undefined): number | null {
  if (text === undefined) return null
  const value = Number(text)
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 ? value : null
}

/** Reads one line the helper printed. Lines that are not ours (anything else it says) give null. */
export function parseOutputLine(line: string): OutputEvent | null {
  const clean = line.replace(/\r$/, '')
  if (clean.startsWith(`${TITLE_TAG}|`)) return { kind: 'title', title: clean.slice(TITLE_TAG.length + 1).trim() }
  if (clean.startsWith(`${FILE_TAG}|`)) {
    const file = clean.slice(FILE_TAG.length + 1).trim()
    return file === '' ? null : { kind: 'file', file }
  }
  if (!clean.startsWith(`${PROGRESS_TAG}|`)) return null
  const [status, done, total, estimate, speed, eta] = clean.slice(PROGRESS_TAG.length + 1).split('|')
  const size = numberOrNull(total) ?? numberOrNull(estimate)
  const whole = size === null || size === 0 ? null : Math.round(size)
  const have = numberOrNull(done)
  if (status === 'finished') return { kind: 'progress', finished: true, received: whole ?? have, total: whole ?? have, speed: null, eta: null }
  return { kind: 'progress', finished: false, received: have, total: whole, speed: numberOrNull(speed), eta: numberOrNull(eta) }
}

/** Whole percent of a running download (never 100 before the helper says it is finished); null while the size is unknown. */
export function percentOf(received: number | null, total: number | null, finished = false): number | null {
  if (finished) return 100
  if (received === null || total === null || total <= 0) return null
  return Math.min(99, Math.floor((received / total) * 100))
}

/** A name for an entry before the helper reports the real title: the page's title without YouTube's additions. */
export function nameFromPageTitle(title: string): string {
  const clean = title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '').trim()
  return clean === '' || clean === 'YouTube' ? 'YouTube video' : clean
}

export const SONG_MESSAGES = {
  noHelper: 'Get the downloader first.',
  notAVideo: 'Open a single YouTube video first. Search pages, playlists and other sites cannot be saved.',
  noMusicFolder: 'Add a music folder first. Saved songs go into a playlist called Downloads inside it.',
  folderGone: 'The music folder is not available right now. Connect its drive and try again.',
  noM4a: 'YouTube offers no M4A audio for this video, so nothing was saved.',
  noVideoFormat: 'YouTube offers no picture up to 1080p for this video, so nothing was saved.',
  noFfmpeg: 'Get ffmpeg first. It joins the picture and the sound of a video and makes every format but M4A.',
  noWebm: 'YouTube offers no WebM picture up to 1080p for this video, so nothing was saved. Try MP4 or MKV.',
  unavailable: 'This video is not available (private, removed or blocked in your country).',
  ageOrLogin: 'YouTube wants a sign-in for this video (age limit or a bot check), so it cannot be saved.',
  network: 'The song could not be fetched. Check your internet connection and try again.',
  blocked: 'YouTube refused the download. Restart Kira Music, which updates the downloader, and try again.',
  noStart: 'The downloader could not be started. Restart Kira Music and try again.',
  noFile: 'The downloader finished but no song file appeared. Restart Kira Music and try again.',
  generic: 'The song could not be saved. Restart Kira Music, which updates the downloader, and try again; YouTube changes often.',
  unknownSource: 'Kira Music does not know the link this file was saved from, so it cannot download it again.',
  notAgain: 'This entry cannot be downloaded again.',
  inUse: 'The new file is complete, but the old one could not be replaced; it may be playing or open in another program. Play another song and try again.',
  otherType: 'The new file has another type than the old one, so the old one was kept.',
  streamRefused: 'The website refused the stream. Open its page again, let the video play a moment, and collect it once more.',
  streamNetwork: 'The stream could not be fetched. Check your internet connection and try again.',
  streamFailed: 'The stream could not be saved. It may be protected, or no longer on the website.',
} as const

/** A plain-words reason why a stream in pieces could not be saved. */
export function streamFailureMessage(stderr: string): string {
  const error = lastError(stderr) ?? stderr
  if (/http error 40[134]|http error 410|forbidden|unauthorized/i.test(error)) return SONG_MESSAGES.streamRefused
  if (/getaddrinfo|timed out|timeout|connection|network|urlopen|name resolution|ssl/i.test(error)) return SONG_MESSAGES.streamNetwork
  return SONG_MESSAGES.streamFailed
}

/** Waits before each new try after YouTube refused a download: 10 s, then 30 s. */
export const RETRY_DELAYS: readonly number[] = [10000, 30000]

/** The line of a refused download that waits to be tried again. */
export function retryMessage(delay: number, next: number, most: number): string {
  return `YouTube refused it; trying again in ${Math.round(delay / 1000)} s (try ${next} of ${most}).`
}

/** The last line the helper marked as an error, without its prefix; null if there is none. */
export function lastError(stderr: string): string | null {
  const lines = stderr.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith('ERROR:'))
  const last = lines[lines.length - 1]
  return last === undefined ? null : last.replace(/^ERROR:\s*/, '')
}

function noFormatMessage(format: DownloadFormat): string {
  if (format === 'webm') return SONG_MESSAGES.noWebm
  if (format === 'mp4' || format === 'mkv') return SONG_MESSAGES.noVideoFormat
  return format === 'm4a' ? SONG_MESSAGES.noM4a : SONG_MESSAGES.generic
}

/** A plain-words reason from what the helper said when it failed. */
export function failureMessage(stderr: string, format: DownloadFormat = 'm4a'): string {
  const error = lastError(stderr) ?? stderr
  if (/requested format is not available|no video formats|format.*not available/i.test(error)) return noFormatMessage(format)
  if (/sign in|confirm your age|not a bot|log in|login required/i.test(error)) return SONG_MESSAGES.ageOrLogin
  if (/private video|unavailable|has been removed|available in your country|made this video available|blocked it|who has blocked|copyright|terminated/i.test(error)) return SONG_MESSAGES.unavailable
  if (/http error 403|http error 429|too many requests|forbidden/i.test(error)) return SONG_MESSAGES.blocked
  if (/getaddrinfo|unable to download|timed out|timeout|connection|network|urlopen|name resolution|ssl/i.test(error)) return SONG_MESSAGES.network
  return SONG_MESSAGES.generic
}

/** The name the person sees for a saved file: the file name without its folder and ending. */
export function songName(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, '')
}

/** Where music videos go when there is a video folder, as the Downloads texts name it: `the folder “Videos\Downloads”`. */
export function videoFolderWhere(folder: string, inside: string = DOWNLOADS_FOLDER): string {
  const name = folder.split(/[\\/]/).filter((part) => part !== '').pop() ?? folder
  return `the folder “${name}\\${inside}”`
}

/** How the downloads of one queue ended; cancelled ones are not counted. */
export interface QueueResult {
  saved: number
  already: number
  failed: number
}

/** The text of the "downloads are done" message: `4 downloads saved, 1 failed`. */
export function queueDoneText({ saved, already, failed }: QueueResult): string {
  const counts: [number, string][] = [[saved, 'saved'], [already, 'already there'], [failed, 'failed']]
  return counts
    .filter(([count]) => count > 0)
    .map(([count, what], index) => (index === 0 ? `${count} ${count === 1 ? 'download' : 'downloads'} ${what}` : `${count} ${what}`))
    .join(', ')
}

export function idle(canSave: boolean): SongDownloadState {
  return { kind: 'idle', canSave }
}
