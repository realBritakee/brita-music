import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { checksumFor } from './downloaderModel.ts'
import { FFMPEG_EXE, FFMPEG_MESSAGES, FFMPEG_SUMS, FFMPEG_ZIP, ffmpegUrl, parseFfmpegVersion, ZIP_PATTERN, type FfmpegState } from './ffmpegModel.ts'

export interface FfmpegDeps {
  /** The folder in the app's own data where ffmpeg lives. */
  folder: string
  /** Where the build comes from (the official address; a test run points it at a local server). */
  base?: string
  /** Fetches a small text file; throws if the answer is not a success. */
  fetchText(url: string): Promise<string>
  /** Fetches a big file straight to disk (the zip is about 200 MB, so it is never held in memory); throws on failure. */
  fetchToFile(url: string, file: string): Promise<void>
  /** Takes `ffmpeg.exe` out of the zip into the folder, keeping its path inside the zip. */
  extract(zip: string, into: string): Promise<void>
  /** Starts the program with a fixed list of arguments (never a shell string) and returns what it printed. */
  run(exe: string, args: readonly string[]): Promise<string>
  report(state: FfmpegState): void
}

export interface Ffmpeg {
  state(): FfmpegState
  /** Looks at the data folder only. Nothing is fetched. */
  find(): Promise<void>
  /** Fetches ffmpeg, checks its fingerprint and keeps it only if it runs. Only the person's click starts this. */
  download(): Promise<void>
  /** The full path of ffmpeg, or null while it is not ready. */
  exePath(): string | null
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

function sha256OfFile(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')))
  })
}

/** The unpacked `ffmpeg.exe`, whatever the build's top folder is called (`<top>/bin/ffmpeg.exe`); null if it is not there. */
async function findUnpacked(folder: string): Promise<string | null> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = path.join(folder, entry.name, 'bin', FFMPEG_EXE)
    if (await isFile(candidate)) return candidate
  }
  return null
}

/**
 * Unpacks only `ffmpeg.exe` with Windows' own `tar.exe` (bsdtar, reads zip files), so no library is needed. The full path under
 * the system folder is used on purpose: a `tar` found through PATH could be GNU tar, which cannot read zip files.
 */
export function extractWithTar(zip: string, into: string): Promise<void> {
  const tar = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', zip, '-C', into, ZIP_PATTERN], { timeout: 300000, windowsHide: true }, (error, _stdout, stderr) =>
      error === null ? resolve() : reject(new Error(`${error.message} ${stderr}`.trim())))
  })
}

export function createFfmpeg(deps: FfmpegDeps): Ffmpeg {
  const exe = path.join(deps.folder, FFMPEG_EXE)
  const work = path.join(deps.folder, 'fetching')
  let current: FfmpegState = { kind: 'missing' }

  const set = (next: FfmpegState) => {
    current = next
    deps.report(next)
  }

  async function versionOf(file: string): Promise<string | null> {
    try {
      return parseFfmpegVersion(await deps.run(file, ['-version']))
    } catch (error) {
      console.error('ffmpeg did not report its version', error)
      return null
    }
  }

  /** Fetches and checks the zip, unpacks it and returns the path of the unpacked program, or the message to show. */
  async function fetchUnpacked(): Promise<{ file?: string; message?: string }> {
    const zip = path.join(work, FFMPEG_ZIP)
    let expected: string | null
    try {
      expected = checksumFor(await deps.fetchText(ffmpegUrl(FFMPEG_SUMS, deps.base)), FFMPEG_ZIP)
      await deps.fetchToFile(ffmpegUrl(FFMPEG_ZIP, deps.base), zip)
    } catch (error) {
      console.error('Fetching ffmpeg failed', error)
      return { message: FFMPEG_MESSAGES.offline }
    }
    if (expected === null || (await sha256OfFile(zip)) !== expected) return { message: FFMPEG_MESSAGES.wrongChecksum }
    try {
      await deps.extract(zip, work)
    } catch (error) {
      console.error('Unpacking ffmpeg failed', error)
      return { message: FFMPEG_MESSAGES.noExtract }
    }
    const file = await findUnpacked(work)
    return file === null ? { message: FFMPEG_MESSAGES.noExtract } : { file }
  }

  async function download(): Promise<void> {
    if (current.kind === 'working' || current.kind === 'ready') return
    set({ kind: 'working' })
    try {
      await rm(work, { recursive: true, force: true })
      await mkdir(work, { recursive: true })
      const got = await fetchUnpacked()
      if (got.file === undefined) {
        set({ kind: 'error', message: got.message ?? FFMPEG_MESSAGES.offline })
        return
      }
      const version = await versionOf(got.file)
      if (version === null) {
        set({ kind: 'error', message: FFMPEG_MESSAGES.noVersion })
        return
      }
      await rename(got.file, exe)
      set({ kind: 'ready', version })
    } catch (error) {
      console.error('Saving ffmpeg failed', error)
      set({ kind: 'error', message: FFMPEG_MESSAGES.offline })
    } finally {
      await rm(work, { recursive: true, force: true }).catch((error) => console.error('Could not remove the unpacked ffmpeg files', error))
    }
  }

  return {
    state: () => current,
    async find() {
      if (current.kind === 'working') return
      if (!(await isFile(exe))) {
        set({ kind: 'missing' })
        return
      }
      const version = await versionOf(exe)
      set(version === null ? { kind: 'error', message: FFMPEG_MESSAGES.broken } : { kind: 'ready', version })
    },
    download,
    exePath: () => (current.kind === 'ready' ? exe : null),
  }
}
