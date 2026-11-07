import { mkdir, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import type { SongDownloadState } from '../shared/types.ts'
import { DOWNLOADS_FOLDER, downloadArgs, failureMessage, idle, parseOutputLine, SONG_MESSAGES, songName, videoLink } from './songDownloadModel.ts'

export interface SongDownloadDeps {
  /** The full path of the downloader, or null while it is not ready. */
  helper(): string | null
  /** The address the browser view shows right now. */
  currentUrl(): string
  /** The first music folder, or null if none was added. */
  musicFolder(): string | null
  /** Where the helper keeps unfinished files (inside the app's own data). */
  tempFolder: string
  /** Starts the helper with a list of arguments, calls `onLine` for each line it prints, and returns how it ended. */
  start(exe: string, args: readonly string[], onLine: (line: string) => void): Promise<{ code: number | null; stderr: string }>
  report(state: SongDownloadState): void
  /** A new song was written; the library should look again. */
  saved(): void
}

export interface SongDownload {
  state(): SongDownloadState
  /** Saves the song of the video the browser shows. Only the person's click starts this. */
  download(): Promise<void>
  /** The browser may have moved: re-reads whether a video is shown, and clears an old message when the address is a new one. Never interrupts a download. */
  pageChanged(): void
}

async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory()
  } catch {
    return false
  }
}

async function namesIn(folder: string): Promise<Set<string>> {
  try {
    return new Set((await readdir(folder)).map((name) => name.toLowerCase()))
  } catch {
    return new Set()
  }
}

export function createSongDownload(deps: SongDownloadDeps): SongDownload {
  let current: SongDownloadState = idle(false)
  let seen = ''
  const set = (next: SongDownloadState) => {
    current = next
    deps.report(next)
  }
  const fail = (message: string): null => {
    set({ kind: 'error', message })
    return null
  }

  /** Checks everything that must be true before the helper starts. Returns what it needs, or null after reporting why not. */
  async function prepare(): Promise<{ exe: string; link: string; home: string } | null> {
    const exe = deps.helper()
    if (exe === null) return fail(SONG_MESSAGES.noHelper)
    const link = videoLink(deps.currentUrl())
    if (link === null) return fail(SONG_MESSAGES.notAVideo)
    const music = deps.musicFolder()
    if (music === null) return fail(SONG_MESSAGES.noMusicFolder)
    if (!(await isFolder(music))) return fail(SONG_MESSAGES.folderGone)
    const home = path.join(music, DOWNLOADS_FOLDER)
    try {
      await mkdir(home, { recursive: true })
      await mkdir(deps.tempFolder, { recursive: true })
    } catch (error) {
      console.error('Could not make the Downloads folder', error)
      return fail(SONG_MESSAGES.folderGone)
    }
    return { exe, link, home }
  }

  let busy = false
  async function download(): Promise<void> {
    if (busy) return
    busy = true
    try {
      await run()
    } finally {
      busy = false
    }
  }

  async function run(): Promise<void> {
    const ready = await prepare()
    if (ready === null) return
    const before = await namesIn(ready.home)
    let title: string | null = null
    let percent: number | null = null
    let file: string | null = null
    set({ kind: 'working', title, percent })

    const onLine = (line: string) => {
      const event = parseOutputLine(line)
      if (event === null) return
      if (event.kind === 'file') {
        file = event.file
        return
      }
      if (event.kind === 'title') title = event.title
      else percent = event.percent
      set({ kind: 'working', title, percent })
    }

    let ended: { code: number | null; stderr: string }
    try {
      ended = await deps.start(ready.exe, downloadArgs(ready.home, deps.tempFolder, ready.link), onLine)
    } catch (error) {
      console.error('The downloader could not be started', error)
      fail(SONG_MESSAGES.noStart)
      return
    }
    if (ended.code !== 0) {
      console.error('The downloader failed', ended.code, ended.stderr.slice(-600))
      fail(failureMessage(ended.stderr))
      return
    }
    if (file === null) {
      fail(SONG_MESSAGES.noFile)
      return
    }
    const already = before.has(path.basename(file).toLowerCase())
    set({ kind: 'done', name: songName(file), already })
    if (!already) deps.saved()
  }

  return {
    state: () => current,
    download,
    pageChanged() {
      if (busy) return
      const address = deps.currentUrl()
      if (address === seen) return
      seen = address
      set(idle(videoLink(address) !== null))
    },
  }
}
