import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { DownloadFormat, DownloadItem, DownloadKind, PlaylistPlace, SongDownloadState } from '../shared/types.ts'
import type { FileProgress, FileRequest, FileTransfer } from './fileDownload.ts'
import { DEFAULT_DOWNLOADS_AT_ONCE } from '../shared/choices.ts'
import { DEFAULT_FORMAT, formatOfFile, kindOf, needsFfmpeg } from '../shared/formats.ts'
import { DOWNLOADS_FOLDER, folderNameFor, formatArgs, videoFolderWhere, failureMessage, idle, nameFromPageTitle, type OwnPlace, parseOutputLine, percentOf, placePrefix, type QueueResult, RETRY_DELAYS, retryMessage, SONG_MESSAGES, songName, streamArgs, streamFailureMessage, videoLink, VIDEOS_FOLDER, withFileName } from './songDownloadModel.ts'

/** A started helper: how it ended, and a way to end it early. */
export interface RunningHelper {
  ended: Promise<{ code: number | null; stderr: string }>
  /** Ends the helper and everything it started. */
  stop(): void
}

export interface SongDownloadDeps {
  /** The full path of the downloader, or null while it is not ready. */
  helper(): string | null
  /** The full path of ffmpeg (needed for music videos), or null while it is not ready. */
  ffmpeg(): string | null
  /** The address the browser view shows right now. */
  currentUrl(): string
  /** The title of the page the browser view shows right now. */
  pageTitle(): string
  /** The first music folder, or null if none was added. */
  musicFolder(): string | null
  /** The first video folder, or null if none was added. Music videos go there; without one, into the music folder. */
  videoFolder(): string | null
  /** Where the helper keeps unfinished files (inside the app's own data). Every download gets its own folder in it. */
  tempFolder: string
  /** Starts the helper with a list of arguments and calls `onLine` for each line it prints. */
  start(exe: string, args: readonly string[], onLine: (line: string) => void): RunningHelper
  /** What the Browser page should say about the video it shows. */
  report(state: SongDownloadState): void
  /** The entries of the Downloads page changed. */
  reportList(items: DownloadItem[]): void
  /** A new song was written; the library should look again. */
  saved(): void
  /** Nothing is waiting or running any more, and at least one download ended since the last call. */
  queueDone(result: QueueResult): void
  /** Starts saving a found media file. */
  startFile(request: FileRequest, report: (progress: FileProgress) => void): FileTransfer
  /** Notes the link a file was saved from, for "Download again". */
  remember(file: string, link: string, kind: DownloadKind): void
  /** The link and kind a file was saved from, or null if the app does not know it. */
  sourceOf(file: string): { link: string; kind: DownloadKind } | null
  /** Puts the new file in place of the old one: copied next to it first, then renamed over it, so a broken copy never replaces it. */
  replaceFile(from: string, to: string): Promise<void>
  /** Waits (ms) before each new try after YouTube refused a download; the tests make them short. */
  retryDelays?: readonly number[]
}

/** A stream in pieces found in the Browser, saved as one MP4 into `folder` (made inside its parent if missing). */
export interface StreamJobRequest {
  /** The address of the stream's list (`.m3u8` or `.mpd`). */
  url: string
  referer: string
  /** Without extension; already safe for Windows. */
  name: string
  folder: string
  /** The folder that must be there before it starts; the folder's parent when left out. */
  root?: string
}

/** A found media file to save. `folder` is the Downloads folder it goes into; null means the music one. */
export interface FileJobRequest {
  url: string
  referer: string
  name: string
  ext: string
  folder: string | null
}

export interface SongDownload {
  state(): SongDownloadState
  list(): DownloadItem[]
  /**
   * Adds the video the browser shows to the list, saved as `format` (M4A, the song, by default).
   * Only the person's click starts this. Resolves when that download has ended.
   */
  download(format?: DownloadFormat): Promise<void>
  /**
   * Adds a clean video link to the list without waiting for it (the link collector); a playlist song goes into its
   * playlist's folder. Plain words if it cannot start, else null.
   */
  downloadLink(link: string, format: DownloadFormat, name: string | null, list?: PlaylistPlace | null, own?: OwnPlace | null, fileName?: string | null): string | null
  /**
   * "Download again": a failed entry is tried again; a finished one, or a file the app once saved, is fetched again and
   * replaces the old file only when the new one is complete. Plain words if it cannot start, else null.
   */
  redownload(target: { id: number } | { file: string }): string | null
  /** Adds a found media file to the list. It shares the places with the songs. Resolves when it has ended. */
  addFile(request: FileJobRequest): Promise<void>
  /** Adds a stream in pieces found in the Browser; the helper and ffmpeg save it as one MP4. Plain words if it cannot start, else null. */
  addStream(request: StreamJobRequest): string | null
  /** Stops a waiting or running download and takes it off the list. */
  cancel(id: number): void
  clearFinished(): void
  /** How many may run at the same time. Running ones are never stopped by a lower number. */
  setLimit(limit: number): void
  /** The saved file of a finished entry, or null. */
  fileOf(id: number): string | null
  /** The program is leaving: ends every running helper and starts nothing more. */
  stopAll(): void
  /** The browser may have moved: re-reads whether a video is shown, and clears an old message when the address is a new one. */
  pageChanged(): void
}

/** Where a download is saved. */
interface Place {
  /** The folder the file is saved in. */
  home: string
  /** The folder that must be there before anything starts (the music or video folder); `home` is made inside it. */
  root: string
  /** Where it is saved in plain words, or undefined for the Downloads or Music Videos playlist. */
  where?: string
  /** A playlist song's number in front of its file name (`07 - `), so the app lists it in the playlist's order. */
  prefix?: string
  /** The person's own name for the file, in place of the video's title. */
  fileName?: string
}

interface Job extends Place {
  item: DownloadItem
  kind: DownloadKind
  /** What a video link is saved as; a found file keeps its own type. */
  format: DownloadFormat
  link: string
  /** "Download again": the file the new one replaces once it is complete; `home` is then a side folder of the app. */
  replace: string | null
  /** The title the helper reported, or null before that. */
  title: string | null
  file: string | null
  running: { stop(): void } | null
  /** Set for a found media file; a song of a video has none. */
  source: FileRequest | null
  /** Set for a stream in pieces found in the Browser: `link` is its list, saved by the helper under this name. */
  stream: { name: string; referer: string } | null
  cancelled: boolean
  /** How often YouTube refused it so far; it is tried again after `retryDelays`. */
  tries: number
  /** A refused job waits until this time (ms) before it starts again; 0 for a new one. */
  notBefore: number
  /** Tells whoever added the job that it is over. */
  settle(): void
}

/** `size` is the saved file's real size when it could be read: a video's progress only counts its last stream (the sound). */
type Outcome = { status: 'done'; file: string; already: boolean; size?: number; replaced?: true } | { status: 'failed'; message: string }

const failed = (message: string): Outcome => ({ status: 'failed', message })

const isActive = (item: DownloadItem): boolean => item.status === 'waiting' || item.status === 'downloading'

async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory()
  } catch {
    return false
  }
}

async function sizeOf(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).size
  } catch {
    return undefined
  }
}

async function namesIn(folder: string): Promise<Set<string>> {
  try {
    return new Set((await readdir(folder)).map((name) => name.toLowerCase()))
  } catch {
    return new Set()
  }
}

async function removeTemp(folder: string): Promise<void> {
  try {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch (error) {
    console.error('Could not remove the unfinished files of a download', error)
  }
}

const VIDEO_ENDINGS = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi'])

function newItem(id: number, name: string, kind: DownloadKind): DownloadItem {
  return { id, name, kind, status: 'waiting', received: null, total: null, speed: null, eta: null, already: false, message: null }
}

export function createSongDownload(deps: SongDownloadDeps): SongDownload {
  let jobs: Job[] = []
  let nextId = 1
  let limit: number = DEFAULT_DOWNLOADS_AT_ONCE
  let closed = false
  let seen = ''
  const retryDelays = deps.retryDelays ?? RETRY_DELAYS
  /** The last result or refusal, shown on the Browser page while it stays on that address. */
  let result: { address: string; state: SongDownloadState } | null = null

  function state(): SongDownloadState {
    const address = deps.currentUrl()
    const link = videoLink(address)
    const job = jobs.find((entry) => entry.link === link && isActive(entry.item))
    if (job?.item.status === 'waiting') return { kind: 'waiting', title: job.title }
    if (job !== undefined) return { kind: 'working', title: job.title, percent: percentOf(job.item.received, job.item.total) }
    if (result !== null && result.address === address) return result.state
    return idle(link !== null)
  }

  /** Only a video saved by the downloader can be fetched again (a found file or stream has no lasting address). */
  const fromLink = (job: Job): boolean => job.source === null && job.stream === null
  const list = (): DownloadItem[] => jobs.map((job) => ({ ...job.item, ...(fromLink(job) && !isActive(job.item) ? { again: true as const } : {}) }))

  /** How the downloads ended since the queue was last empty. */
  let ended: QueueResult = { saved: 0, already: 0, failed: 0 }

  function count(item: DownloadItem): void {
    if (item.status === 'failed') ended.failed += 1
    else if (item.already) ended.already += 1
    else ended.saved += 1
  }

  function reportWhenOver(): void {
    if (ended.saved + ended.already + ended.failed === 0 || jobs.some((job) => isActive(job.item))) return
    const result = ended
    ended = { saved: 0, already: 0, failed: 0 }
    deps.queueDone(result)
  }

  function publish(): void {
    // While the program leaves, the window and its browser view may be gone already.
    if (closed) return
    deps.report(state())
    deps.reportList(list())
    reportWhenOver()
  }

  function refuse(message: string): Promise<void> {
    result = { address: deps.currentUrl(), state: { kind: 'error', message } }
    deps.report(state())
    return Promise.resolve()
  }

  /** Runs the helper for one job. Returns how it ended, or null if the person cancelled it. */
  async function work(job: Job, temp: string): Promise<Outcome | null> {
    if (!(await isFolder(job.root))) return failed(SONG_MESSAGES.folderGone)
    try {
      await mkdir(job.home, { recursive: true })
      await mkdir(temp, { recursive: true })
    } catch (error) {
      console.error('Could not make the Downloads folder', error)
      return failed(SONG_MESSAGES.folderGone)
    }
    const exe = deps.helper()
    if (exe === null) return failed(SONG_MESSAGES.noHelper)
    // An M4A song uses ffmpeg only for its cover, if it is there; every other format cannot be saved without it.
    const ffmpeg = deps.ffmpeg()
    if (needsFfmpeg(job.format) && ffmpeg === null) return failed(SONG_MESSAGES.noFfmpeg)
    const before = await namesIn(job.home)
    if (job.cancelled) return null

    let ended: { code: number | null; stderr: string }
    try {
      // "Download again" keeps the old name, so the new file is saved without a number.
      const prefix = job.replace === null ? job.prefix ?? '' : ''
      const args = job.stream !== null && ffmpeg !== null
        ? streamArgs(job.home, temp, job.link, ffmpeg, job.stream.name, job.stream.referer)
        : linkArgs(job, temp, ffmpeg, prefix)
      const helper = deps.start(exe, args, (line) => read(job, line))
      job.running = helper
      ended = await helper.ended
    } catch (error) {
      console.error('The downloader could not be started', error)
      return failed(SONG_MESSAGES.noStart)
    }
    if (job.cancelled) return null
    if (ended.code !== 0) {
      console.error('The downloader failed', ended.code, ended.stderr.slice(-600))
      return failed(job.stream === null ? failureMessage(ended.stderr, job.format) : streamFailureMessage(ended.stderr))
    }
    if (job.file === null) return failed(SONG_MESSAGES.noFile)
    if (job.replace !== null) return placeNew(job.file, job.replace)
    const name = path.basename(job.file)
    // A file still in the unfinished folder was not moved: a song of that name is in Downloads already.
    const stayed = job.file.toLowerCase().startsWith(`${temp.toLowerCase()}${path.sep}`)
    const file = path.join(job.home, name)
    return { status: 'done', file, already: stayed || before.has(name.toLowerCase()), size: await sizeOf(file) }
  }

  /** The arguments of a video link; "Download again" needs no own name, since the new file takes the old one's. */
  function linkArgs(job: Job, temp: string, ffmpeg: string | null, prefix: string): string[] {
    const args = formatArgs(job.format, job.home, temp, job.link, ffmpeg, prefix)
    return job.fileName === undefined || job.replace !== null ? args : withFileName(args, prefix, job.fileName)
  }

  /** "Download again": the complete new file takes the place (and the name) of the old one, so hearts and plays stay. */
  async function placeNew(file: string, target: string): Promise<Outcome> {
    if (path.extname(file).toLowerCase() !== path.extname(target).toLowerCase()) return failed(SONG_MESSAGES.otherType)
    try {
      await deps.replaceFile(file, target)
    } catch (error) {
      console.error('Could not replace the old file', error)
      return failed(SONG_MESSAGES.inUse)
    }
    return { status: 'done', file: target, already: false, replaced: true, size: await sizeOf(target) }
  }

  /** One line of the helper's output. */
  function read(job: Job, line: string): void {
    if (job.cancelled) return
    const event = parseOutputLine(line)
    if (event === null) return
    if (event.kind === 'file') {
      job.file = event.file
      return
    }
    if (event.kind === 'title') {
      job.title = event.title
      // A stream's own title is its list's file name ("master"); it keeps the name of its page.
      if (event.title !== '' && job.stream === null && job.fileName === undefined) job.item.name = event.title
    } else {
      Object.assign(job.item, { received: event.received, total: event.total, speed: event.speed, eta: event.eta })
    }
    publish()
  }

  function finish(job: Job, outcome: Outcome): void {
    Object.assign(job.item, { status: outcome.status, speed: null, eta: null })
    let shown: SongDownloadState
    if (outcome.status === 'failed') {
      job.item.message = outcome.message
      shown = { kind: 'error', message: outcome.message }
    } else {
      job.file = outcome.file
      job.item.already = outcome.already
      if (outcome.replaced) job.item.replaced = true
      // A stream's list address stops working soon, so it is not kept for "Download again".
      if (job.stream === null) deps.remember(outcome.file, job.link, job.kind)
      if (job.where !== undefined) job.item.where = job.where
      if (outcome.size !== undefined) Object.assign(job.item, { received: outcome.size, total: outcome.size })
      // A stream keeps its ending, as found files do: the download menu finds its row by name and ending.
      job.item.name = job.stream === null ? songName(outcome.file) : path.basename(outcome.file)
      shown = { kind: 'done', name: job.item.name, already: outcome.already, ...(job.kind === 'video' ? { video: true as const } : {}), ...(job.where === undefined ? {} : { where: job.where }) }
    }
    count(job.item)
    const address = deps.currentUrl()
    if (videoLink(address) === job.link) result = { address, state: shown }
    if (outcome.status === 'done' && !outcome.already) deps.saved()
  }

  /** The side folder a "Download again" saves into before the new file replaces the old one. */
  const sideFolder = (id: number): string => path.join(deps.tempFolder, `${id}-new`)

  /** Saves a found media file. Returns how it ended, or null if the person cancelled it. */
  async function workFile(job: Job, source: FileRequest): Promise<Outcome | null> {
    const transfer = deps.startFile(source, (progress) => {
      if (job.cancelled) return
      Object.assign(job.item, progress)
      publish()
    })
    job.running = transfer
    return transfer.ended
  }

  function finishFile(job: Job, outcome: Outcome): void {
    Object.assign(job.item, { status: outcome.status, speed: null, eta: null })
    if (outcome.status === 'failed') {
      job.item.message = outcome.message
      count(job.item)
      return
    }
    job.file = outcome.file
    job.item.already = outcome.already
    count(job.item)
    job.item.name = path.basename(outcome.file)
    if (job.item.total !== null) job.item.received = job.item.total
    if (!outcome.already) deps.saved()
  }

  /**
   * YouTube refuses about one download in six at random ("HTTP Error 403"); the same video works a little later
   * (tried on the real helper 2026-12-19). Such a refusal waits and tries again, a few times, before it counts as failed.
   */
  function retryLater(job: Job, outcome: Outcome | null): boolean {
    if (outcome?.status !== 'failed' || outcome.message !== SONG_MESSAGES.blocked || !fromLink(job)) return false
    const delay = retryDelays[job.tries]
    if (delay === undefined || closed) return false
    job.tries += 1
    job.notBefore = Date.now() + delay
    job.file = null
    Object.assign(job.item, { status: 'waiting', received: null, total: null, speed: null, eta: null, message: retryMessage(delay, job.tries + 1, retryDelays.length + 1) })
    setTimeout(() => {
      pump()
      publish()
    }, delay)
    return true
  }

  async function run(job: Job): Promise<void> {
    const temp = path.join(deps.tempFolder, String(job.item.id))
    let again = false
    try {
      const outcome = job.source === null ? await work(job, temp) : await workFile(job, job.source)
      again = !job.cancelled && retryLater(job, outcome)
      if (outcome !== null && !job.cancelled && !again) {
        if (job.source === null) finish(job, outcome)
        else finishFile(job, outcome)
      }
    } catch (error) {
      console.error('A download broke off', error)
      finish(job, failed(SONG_MESSAGES.generic))
    } finally {
      await removeTemp(temp)
      if (job.replace !== null) await removeTemp(job.home)
      pump()
      publish()
      if (!again) job.settle()
    }
  }

  /** Starts waiting jobs, oldest first, while there is a free place. */
  function pump(): void {
    if (closed) return
    let running = jobs.filter((job) => job.item.status === 'downloading').length
    for (const job of jobs) {
      if (running >= limit) return
      if (job.item.status !== 'waiting' || job.notBefore > Date.now()) continue
      job.item.message = null
      job.item.status = 'downloading'
      running += 1
      void run(job)
    }
  }

  /**
   * Where a download of this kind goes: a music video into Downloads of the first video folder, else a playlist of the
   * first music folder. A playlist song goes into a folder named after its playlist instead, numbered by its place.
   */
  function placeFor(kind: DownloadKind, list: PlaylistPlace | null = null, own: OwnPlace | null = null): Place | null {
    const prefix = list === null ? {} : { prefix: placePrefix(list.position, list.total) }
    // A folder of its own (Step 6e) wins over the playlist's; a playlist song keeps its number there.
    if (own !== null) return { ...own, ...prefix }
    const folder = list === null ? null : folderNameFor(list.title)
    const videos = kind === 'video' ? deps.videoFolder() : null
    if (videos !== null) return { home: path.join(videos, folder ?? DOWNLOADS_FOLDER), root: videos, where: videoFolderWhere(videos, folder ?? DOWNLOADS_FOLDER), ...prefix }
    const music = deps.musicFolder()
    if (music === null) return null
    if (folder !== null) return { home: path.join(music, folder), root: music, where: `the playlist “${folder}”`, ...prefix }
    return { home: path.join(music, kind === 'video' ? VIDEOS_FOLDER : DOWNLOADS_FOLDER), root: music }
  }

  /** Why a download in this format cannot start right now, or null. */
  function helperProblem(format: DownloadFormat): string | null {
    if (deps.helper() === null) return SONG_MESSAGES.noHelper
    if (needsFfmpeg(format) && deps.ffmpeg() === null) return SONG_MESSAGES.noFfmpeg
    return null
  }

  const busy = (link: string, format: DownloadFormat): boolean => jobs.some((job) => job.link === link && job.format === format && isActive(job.item))

  /** Adds a checked download to the list. Resolves when it has ended. */
  function queue(link: string, format: DownloadFormat, name: string, place: Place, replace: string | null): Promise<void> {
    // A new try replaces the finished or failed entry of the same video and format (other formats of one video stay apart).
    jobs = jobs.filter((job) => job.link !== link || job.format !== format)
    const id = nextId++
    const kind = kindOf(format)
    return new Promise<void>((resolve) => {
      jobs.push({
        item: newItem(id, name, kind),
        kind,
        format,
        link,
        ...(replace === null ? place : { home: sideFolder(id), root: path.dirname(replace) }),
        replace,
        title: null,
        file: null,
        running: null,
        source: null,
        stream: null,
        cancelled: false,
        tries: 0,
        notBefore: 0,
        settle: resolve,
      })
      pump()
      publish()
    })
  }

  function download(format: DownloadFormat = DEFAULT_FORMAT): Promise<void> {
    const problem = helperProblem(format)
    if (problem !== null) return refuse(problem)
    const link = videoLink(deps.currentUrl())
    if (link === null) return refuse(SONG_MESSAGES.notAVideo)
    const place = placeFor(kindOf(format))
    if (place === null) return refuse(SONG_MESSAGES.noMusicFolder)
    if (busy(link, format)) return Promise.resolve()
    result = null
    return queue(link, format, nameFromPageTitle(deps.pageTitle()), place, null)
  }

  function downloadLink(link: string, format: DownloadFormat, name: string | null, list: PlaylistPlace | null = null, own: OwnPlace | null = null, fileName: string | null = null): string | null {
    const problem = helperProblem(format)
    if (problem !== null) return problem
    const place = placeFor(kindOf(format), list, own)
    if (place === null) return SONG_MESSAGES.noMusicFolder
    if (!busy(link, format)) void queue(link, format, name ?? 'YouTube video', fileName === null ? place : { ...place, fileName }, null)
    return null
  }

  /**
   * What "Download again" fetches: the link, its format, a name, and the file it replaces (null: a fresh download).
   * A saved file is fetched in its own format, so the new file can take its place. A failed entry is tried again in
   * the place it was meant for (a playlist song keeps its folder and number).
   */
  function againOf(target: { id: number } | { file: string }): { link: string; format: DownloadFormat; name: string; replace: string | null; place?: Place } | string {
    if ('file' in target) {
      const source = deps.sourceOf(target.file)
      if (source === null) return SONG_MESSAGES.unknownSource
      const format = formatOfFile(target.file) ?? (source.kind === 'video' ? 'mp4' : 'm4a')
      return { link: source.link, format, name: songName(target.file), replace: target.file }
    }
    const job = jobs.find((entry) => entry.item.id === target.id)
    if (job === undefined || !fromLink(job) || isActive(job.item)) return SONG_MESSAGES.notAgain
    const replace = job.item.status === 'done' ? job.file : job.replace
    const place = replace === null ? { place: { home: job.home, root: job.root, where: job.where, prefix: job.prefix, fileName: job.fileName } } : {}
    return { link: job.link, format: job.format, name: job.item.name, replace, ...place }
  }

  function redownload(target: { id: number } | { file: string }): string | null {
    const again = againOf(target)
    if (typeof again === 'string') return again
    const problem = helperProblem(again.format)
    if (problem !== null) return problem
    if (busy(again.link, again.format)) return null
    const place = again.place ?? placeFor(kindOf(again.format))
    if (again.replace === null && place === null) return SONG_MESSAGES.noMusicFolder
    void queue(again.link, again.format, again.name, place ?? { home: '', root: '' }, again.replace)
    return null
  }

  function addFile(request: FileJobRequest): Promise<void> {
    const music = deps.musicFolder()
    const folder = request.folder ?? (music === null ? null : path.join(music, DOWNLOADS_FOLDER))
    if (jobs.some((job) => job.link === request.url && isActive(job.item))) return Promise.resolve()
    jobs = jobs.filter((job) => job.link !== request.url)
    const name = `${request.name}.${request.ext}`
    const kind: DownloadKind = VIDEO_ENDINGS.has(request.ext.toLowerCase()) ? 'video' : 'audio'
    return new Promise<void>((resolve) => {
      const job: Job = {
        item: newItem(nextId++, name, kind),
        kind,
        format: kind === 'video' ? 'mp4' : 'm4a',
        link: request.url,
        home: folder ?? '',
        root: folder ?? '',
        replace: null,
        title: null,
        file: null,
        running: null,
        source: folder === null ? null : { url: request.url, referer: request.referer, folder, name: request.name, ext: request.ext },
        stream: null,
        cancelled: false,
        tries: 0,
        notBefore: 0,
        settle: resolve,
      }
      jobs.push(job)
      if (folder === null) {
        // An audio file has nowhere to go without a music folder.
        Object.assign(job.item, { status: 'failed', message: SONG_MESSAGES.noMusicFolder })
        count(job.item)
        resolve()
      }
      pump()
      publish()
    })
  }

  function addStream(request: StreamJobRequest): string | null {
    // MP4 needs ffmpeg as well: it joins the pieces, and picture and sound.
    const problem = helperProblem('mp4')
    if (problem !== null) return problem
    if (busy(request.url, 'mp4')) return null
    jobs = jobs.filter((job) => job.link !== request.url)
    jobs.push({
      item: newItem(nextId++, `${request.name}.mp4`, 'video'),
      kind: 'video',
      format: 'mp4',
      link: request.url,
      home: request.folder,
      root: request.root ?? path.dirname(request.folder),
      replace: null,
      title: null,
      file: null,
      running: null,
      source: null,
      stream: { name: request.name, referer: request.referer },
      cancelled: false,
      tries: 0,
      notBefore: 0,
      settle: () => {},
    })
    pump()
    publish()
    return null
  }

  function cancel(id: number): void {
    const job = jobs.find((entry) => entry.item.id === id)
    if (job === undefined || !isActive(job.item)) return
    const waiting = job.item.status === 'waiting'
    job.cancelled = true
    jobs = jobs.filter((entry) => entry !== job)
    // A running job settles itself once its helper has ended; a waiting one never starts.
    if (waiting) job.settle()
    else job.running?.stop()
    pump()
    publish()
  }

  return {
    state,
    list,
    download,
    downloadLink,
    redownload,
    addFile,
    addStream,
    cancel,
    clearFinished() {
      jobs = jobs.filter((job) => isActive(job.item))
      publish()
    },
    setLimit(next) {
      // Every saved setting passes through here, a volume change too.
      if (next === limit) return
      limit = next
      pump()
      publish()
    },
    fileOf(id) {
      const job = jobs.find((entry) => entry.item.id === id)
      return job?.item.status === 'done' ? job.file : null
    },
    stopAll() {
      closed = true
      for (const job of jobs) {
        if (!isActive(job.item)) continue
        job.cancelled = true
        job.running?.stop()
      }
    },
    pageChanged() {
      const address = deps.currentUrl()
      if (address === seen) return
      seen = address
      if (result !== null && result.address !== address) result = null
      deps.report(state())
    },
  }
}
