import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { checksumFor, EXE_NAME, looksLikeProgram, matchesChecksum, MESSAGES, parseVersion, releaseUrl, SUMS_NAME, type DownloaderState } from './downloaderModel.ts'

export interface DownloaderDeps {
  /** The folder in the app's own data where the helper lives. */
  folder: string
  /** Where the release files come from (the official GitHub address; a test run points it at a local server). */
  base?: string
  /** Fetches a file; throws if the answer is not a success. */
  fetchBytes(url: string): Promise<Uint8Array>
  /** Starts the helper with a fixed list of arguments (never a shell string) and returns what it printed. */
  run(exe: string, args: readonly string[]): Promise<string>
  report(state: DownloaderState): void
}

export interface Downloader {
  state(): DownloaderState
  /** Looks at the data folder only. Nothing is fetched. */
  find(): Promise<void>
  /** Fetches the helper, checks its fingerprint and keeps it only if it runs. Only the person's click starts this. */
  download(): Promise<void>
  /** Lets a ready helper update itself (`-U`), silently. The app does this at every start. */
  update(): Promise<void>
  /** The full path of the helper, or null while it is not ready. */
  exePath(): string | null
}

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

export function createDownloader(deps: DownloaderDeps): Downloader {
  const exe = path.join(deps.folder, EXE_NAME)
  const fresh = path.join(deps.folder, 'yt-dlp.new.exe')
  let current: DownloaderState = { kind: 'missing' }

  const set = (next: DownloaderState) => {
    current = next
    deps.report(next)
  }

  async function versionOf(file: string): Promise<string | null> {
    try {
      return parseVersion(await deps.run(file, ['--version']))
    } catch (error) {
      console.error('The downloader did not report its version', error)
      return null
    }
  }

  async function fetchChecked(): Promise<{ data?: Uint8Array; message?: string }> {
    let sums: string
    let data: Uint8Array
    try {
      sums = Buffer.from(await deps.fetchBytes(releaseUrl(SUMS_NAME, deps.base))).toString('utf8')
      data = await deps.fetchBytes(releaseUrl(EXE_NAME, deps.base))
    } catch (error) {
      console.error('Fetching the downloader failed', error)
      return { message: MESSAGES.offline }
    }
    if (!matchesChecksum(data, checksumFor(sums, EXE_NAME))) return { message: MESSAGES.wrongChecksum }
    if (!looksLikeProgram(data)) return { message: MESSAGES.notAProgram }
    return { data }
  }

  async function download(): Promise<void> {
    if (current.kind === 'working' || current.kind === 'ready') return
    set({ kind: 'working', what: 'download' })
    try {
      const got = await fetchChecked()
      if (got.data === undefined) {
        set({ kind: 'error', message: got.message ?? MESSAGES.offline })
        return
      }
      await mkdir(deps.folder, { recursive: true })
      await writeFile(fresh, got.data)
      const version = await versionOf(fresh)
      if (version === null) {
        await rm(fresh, { force: true })
        set({ kind: 'error', message: MESSAGES.noVersion })
        return
      }
      await rename(fresh, exe)
      set({ kind: 'ready', version })
    } catch (error) {
      console.error('Saving the downloader failed', error)
      await rm(fresh, { force: true }).catch(() => undefined)
      set({ kind: 'error', message: MESSAGES.offline })
    }
  }

  async function update(): Promise<void> {
    if (current.kind !== 'ready') return
    set({ kind: 'working', what: 'update' })
    try {
      await deps.run(exe, ['-U'])
    } catch (error) {
      // Without a connection the helper at hand is simply used as it is.
      console.error('Updating the downloader failed', error)
    }
    const version = await versionOf(exe)
    set(version === null ? { kind: 'error', message: MESSAGES.broken } : { kind: 'ready', version })
  }

  return {
    state: () => current,
    async find() {
      if (current.kind === 'working') return
      if (!(await exists(exe))) {
        set({ kind: 'missing' })
        return
      }
      const version = await versionOf(exe)
      set(version === null ? { kind: 'error', message: MESSAGES.broken } : { kind: 'ready', version })
    },
    download,
    update,
    exePath: () => (current.kind === 'ready' ? exe : null),
  }
}
