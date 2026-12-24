/**
 * "Equal loudness": how much a song is turned down. A ReplayGain tag in the file is used when there is one,
 * otherwise ffmpeg measures the song. The music files are only read; the results are kept in the app's data folder.
 */

/** The common level in LUFS. Louder songs are turned down to it; quieter songs stay as they are. */
export const TARGET_LUFS = -14
/** The level a ReplayGain tag aims at, so a tag and a measurement mean the same. */
const REPLAYGAIN_LUFS = -18
/** A long run of songs is written to disk at most this often. */
const SAVE_EVERY_MS = 5000

export interface Loud {
  size: number
  mtimeMs: number
  /** Integrated loudness of the song in LUFS. */
  lufs: number
}

/** Kept by lower-case song path. */
export type LoudMap = Record<string, Loud>

export interface LoudnessDeps {
  load(): Promise<LoudMap>
  save(map: LoudMap): Promise<void>
  /** The size and change time of a file, or null if it is not there. */
  stamp(file: string): Promise<{ size: number; mtimeMs: number } | null>
  /** The ReplayGain track gain of the file's tags in dB, or null if it has none. */
  tagGain(file: string): Promise<number | null>
  /** The full path of ffmpeg, or null while it is not there. */
  ffmpeg(): string | null
  /** Runs ffmpeg and returns what it printed about the sound; rejects if it fails. */
  run(exe: string, args: readonly string[]): Promise<string>
  /** Every song of the library. */
  songs(): string[]
}

export interface Loudness {
  /**
   * The factor for the player's volume, 0 to 1; 1 when the song's loudness is not known. Asked for the playing song, or
   * with `ahead` for the one after it. A song that was skipped before its turn to be measured gets 1.
   */
  gain(file: string, ahead?: boolean): Promise<number>
  /** While on, every song not yet known is measured in the background, one at a time. */
  setEnabled(on: boolean): void
  /** The library changed or ffmpeg arrived: look for songs to measure again. */
  wake(): void
}

/** ffmpeg's arguments to measure one song. Only the sound is read, and nothing is written. */
export function loudnessArgs(file: string): string[] {
  return ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=framelog=verbose', '-f', 'null', '-']
}

/** The integrated loudness from ffmpeg's summary, or null if it printed none. */
export function parseLoudness(output: string): number | null {
  const found = [...output.matchAll(/^\s*I:\s+(-?\d+(?:\.\d+)?) LUFS/gm)].at(-1)
  return found === undefined ? null : Number(found[1])
}

export function gainFor(lufs: number): number {
  return Math.min(1, 10 ** ((TARGET_LUFS - lufs) / 20))
}

export function sanitizeLoudness(data: unknown): LoudMap {
  const raw = typeof data === 'object' && data !== null ? (data as { songs?: unknown }).songs : null
  if (typeof raw !== 'object' || raw === null) return {}
  const map: LoudMap = {}
  for (const [file, value] of Object.entries(raw)) {
    if (typeof value !== 'object' || value === null) continue
    const { size, mtimeMs, lufs } = value as Record<string, unknown>
    if (typeof size !== 'number' || typeof mtimeMs !== 'number' || typeof lufs !== 'number' || !Number.isFinite(lufs)) continue
    map[file] = { size, mtimeMs, lufs }
  }
  return map
}

/** Lets one song at a time be measured: the playing song first, then the next one, then the rest of the library. */
function createTurns() {
  /** The songs somebody still wants to know about, the most urgent first. */
  const wanted = { playing: '', next: '', library: '' }
  const waiting = new Map<string, (go: boolean) => void>()
  let busy = false

  const order = (): string[] => [wanted.playing, wanted.next, wanted.library]

  return {
    want(who: keyof typeof wanted, key: string): void {
      wanted[who] = key
      for (const [song, answer] of waiting) {
        if (order().includes(song)) continue
        waiting.delete(song)
        answer(false)
      }
    },
    /** Waits for this song's turn. False when nobody wants it any more. */
    take(key: string): Promise<boolean> {
      if (!order().includes(key)) return Promise.resolve(false)
      if (busy) return new Promise((resolve) => waiting.set(key, resolve))
      busy = true
      return Promise.resolve(true)
    },
    /** Ends a turn and gives it to the most urgent song that waits. */
    pass(): void {
      const key = order().find((song) => waiting.has(song))
      const answer = key === undefined ? undefined : waiting.get(key)
      if (key === undefined || answer === undefined) {
        busy = false
        return
      }
      waiting.delete(key)
      answer(true)
    },
  }
}

export function createLoudness(deps: LoudnessDeps): Loudness {
  const turns = createTurns()
  let known: Promise<LoudMap> | null = null
  const working = new Map<string, Promise<number | null>>()
  /** Songs ffmpeg could not measure; not tried again until the next start. */
  const failed = new Set<string>()
  let enabled = false
  let filling = false
  let again = false
  let unsaved = false
  let saveTimer: ReturnType<typeof setTimeout> | undefined

  const map = (): Promise<LoudMap> => (known ??= deps.load().catch((error: unknown) => {
    console.error('Could not read the measured loudness', error)
    return {}
  }))

  function saveLater(all: LoudMap): void {
    unsaved = true
    saveTimer ??= setTimeout(() => {
      saveTimer = undefined
      if (!unsaved) return
      unsaved = false
      deps.save(all).catch((error: unknown) => console.error('Could not keep the measured loudness', error))
    }, SAVE_EVERY_MS)
  }

  async function fromTag(file: string): Promise<number | null> {
    const gain = await deps.tagGain(file)
    return gain === null || !Number.isFinite(gain) ? null : REPLAYGAIN_LUFS - gain
  }

  async function measure(file: string): Promise<number | null> {
    const exe = deps.ffmpeg()
    const key = file.toLowerCase()
    if (exe === null || failed.has(key)) return null
    if (!(await turns.take(key))) return null
    try {
      const lufs = parseLoudness(await deps.run(exe, loudnessArgs(file)))
      if (lufs !== null) return lufs
      console.error('ffmpeg told no loudness', file)
    } catch (error) {
      console.error('ffmpeg could not measure a song', file, error)
    } finally {
      turns.pass()
    }
    failed.add(key)
    return null
  }

  async function find(file: string): Promise<number | null> {
    const stamp = await deps.stamp(file)
    if (stamp === null) return null
    const all = await map()
    const key = file.toLowerCase()
    const kept = all[key]
    if (kept !== undefined && kept.size === stamp.size && kept.mtimeMs === stamp.mtimeMs) return kept.lufs
    const lufs = (await fromTag(file)) ?? (await measure(file))
    if (lufs === null) return null
    all[key] = { ...stamp, lufs }
    saveLater(all)
    return lufs
  }

  /** The loudness of a song; two askers of the same song share one measurement. */
  function lufsOf(file: string): Promise<number | null> {
    const key = file.toLowerCase()
    const running = working.get(key)
    if (running !== undefined) return running
    const job = find(file)
      .catch((error: unknown) => {
        console.error('Could not find the loudness of a song', file, error)
        return null
      })
      .finally(() => working.delete(key))
    working.set(key, job)
    return job
  }

  async function fill(): Promise<void> {
    if (filling) {
      again = true
      return
    }
    filling = true
    do {
      again = false
      for (const file of deps.songs()) {
        if (!enabled || again) break
        turns.want('library', file.toLowerCase())
        await lufsOf(file)
      }
    } while (enabled && again)
    turns.want('library', '')
    filling = false
  }

  const wake = (): void => {
    if (enabled) void fill()
  }

  return {
    async gain(file, ahead = false) {
      turns.want(ahead ? 'next' : 'playing', file.toLowerCase())
      const lufs = await lufsOf(file)
      return lufs === null ? 1 : gainFor(lufs)
    },
    setEnabled(on) {
      if (on === enabled) return
      enabled = on
      wake()
    },
    wake,
  }
}
