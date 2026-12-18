import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import type { Cover } from './covers.ts'

/** Seconds into the video where the still is taken; a video shorter than the first gets the next one. */
export const STILL_AT = [20, 0]
const AT_ONCE = 2

export interface StillDeps {
  /** Where the stills are kept (inside the app's own data folder). */
  folder: string
  /** The full path of ffmpeg, or null while it is not there. */
  ffmpeg(): string | null
  /** Runs ffmpeg with these arguments; rejects if it fails. */
  run(exe: string, args: readonly string[]): Promise<void>
}

/** ffmpeg's arguments for one still: one picture at `seconds`, 480 px wide, as JPEG. */
export function stillArgs(file: string, out: string, seconds: number): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', '-y', out]
}

/** The name of a video's still: it changes when the file changes, so an old still is never shown for a new file. */
export function stillName(file: string, size: number, mtimeMs: number): string {
  return `${createHash('sha1').update(`${file.toLowerCase()}|${size}|${Math.round(mtimeMs)}`).digest('hex')}.jpg`
}

async function readIfThere(file: string): Promise<Uint8Array | null> {
  try {
    const data = await readFile(file)
    return data.length > 0 ? data : null
  } catch {
    return null
  }
}

/** Makes and keeps one still per video with ffmpeg, at most two at a time. Without ffmpeg there are none. */
export function createStills(deps: StillDeps): { get(file: string): Promise<Cover | null> } {
  const working = new Map<string, Promise<Cover | null>>()
  const failed = new Set<string>()
  let running = 0
  const waiting: Array<() => void> = []

  async function turn<T>(job: () => Promise<T>): Promise<T> {
    if (running >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve))
    running++
    try {
      return await job()
    } finally {
      running--
      waiting.shift()?.()
    }
  }

  async function make(exe: string, file: string, target: string): Promise<Cover | null> {
    await mkdir(deps.folder, { recursive: true })
    const part = `${target.slice(0, -4)}.part.jpg`
    for (const seconds of STILL_AT) {
      try {
        await deps.run(exe, stillArgs(file, part, seconds))
      } catch (error) {
        console.error('ffmpeg could not take a still', file, error)
      }
      const data = await readIfThere(part)
      if (data === null) continue
      await rename(part, target)
      return { data, type: 'image/jpeg' }
    }
    await rm(part, { force: true })
    return null
  }

  async function find(file: string): Promise<Cover | null> {
    const exe = deps.ffmpeg()
    if (exe === null) return null
    let info
    try {
      info = await stat(file)
    } catch {
      return null
    }
    const name = stillName(file, info.size, info.mtimeMs)
    const target = path.join(deps.folder, name)
    const kept = await readIfThere(target)
    if (kept !== null) return { data: kept, type: 'image/jpeg' }
    if (failed.has(name)) return null
    const cover = await turn(() => make(exe, file, target)).catch((error: unknown) => {
      console.error('Could not keep the still of a video', file, error)
      return null
    })
    if (cover === null) failed.add(name)
    return cover
  }

  return {
    get(file) {
      const key = file.toLowerCase()
      const running = working.get(key)
      if (running !== undefined) return running
      const job = find(file).finally(() => working.delete(key))
      working.set(key, job)
      return job
    },
  }
}
