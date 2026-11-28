import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { listsAreOld } from './adblockModel.ts'
import type { AdblockState } from '../shared/types.ts'

export interface AdblockOptions<Engine> {
  /** Where the ready-made rules are kept between starts. */
  file: string
  /** Builds fresh rules from the filter lists on the internet. */
  fetchLists(): Promise<Engine>
  load(data: Uint8Array): Engine
  save(engine: Engine): Uint8Array
  /** Starts (or stops) blocking in the browser's session. */
  attach(engine: Engine): void
  detach(engine: Engine): void
  now(): number
  report(state: AdblockState): void
}

export interface Adblock {
  /** Switches blocking on or off. Switching on loads the saved lists and fetches new ones when they are old. */
  setEnabled(on: boolean): Promise<void>
  /** Fetches the lists again because the person asked. */
  update(): Promise<void>
  state(): AdblockState
}

const NOT_LOADED = 'Could not load the filter lists. Nothing is blocked. Check your internet connection and press “Update lists”.'
const NOT_UPDATED = 'Could not update the filter lists. The old ones are still used.'

export function createAdblock<Engine>(options: AdblockOptions<Engine>): Adblock {
  let enabled = false
  let engine: Engine | null = null
  /** The rules that block right now, if any. */
  let attached: Engine | null = null
  let updatedAt: number | null = null
  let problem: string | null = null
  let working: Promise<void> | null = null

  function state(): AdblockState {
    return { enabled, blocking: attached !== null, working: working !== null, updatedAt, problem }
  }

  const publish = (): void => options.report(state())

  /** Makes the browser's session match the setting and the rules at hand. */
  function apply(): void {
    const wanted = enabled ? engine : null
    if (attached === wanted) return
    if (attached !== null) {
      options.detach(attached)
      attached = null
    }
    if (wanted === null) return
    options.attach(wanted)
    attached = wanted
  }

  async function readSaved(): Promise<void> {
    try {
      const [data, info] = await Promise.all([readFile(options.file), stat(options.file)])
      engine = options.load(new Uint8Array(data))
      updatedAt = info.mtimeMs
    } catch (error) {
      // No file yet is normal. A damaged one, or one from an older library, is simply fetched again.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not read the saved filter lists', error)
    }
  }

  async function write(fresh: Engine): Promise<void> {
    try {
      await mkdir(path.dirname(options.file), { recursive: true })
      await writeFile(`${options.file}.tmp`, options.save(fresh))
      await rename(`${options.file}.tmp`, options.file)
    } catch (error) {
      console.error('Could not save the filter lists; they are fetched again at the next start', error)
    }
  }

  async function fetchFresh(): Promise<void> {
    problem = null
    publish()
    let fresh: Engine
    try {
      fresh = await options.fetchLists()
    } catch (error) {
      console.error('Could not fetch the filter lists', error)
      problem = engine === null ? NOT_LOADED : NOT_UPDATED
      return
    }
    engine = fresh
    updatedAt = options.now()
    apply()
    await write(fresh)
  }

  /** One load or fetch at a time; a second request joins the running one. */
  function run(work: () => Promise<void>): Promise<void> {
    if (working !== null) return working
    working = work()
      .catch((error: unknown) => {
        console.error('The ad blocker failed', error)
        problem = 'The ad blocker could not be started.'
      })
      .finally(() => {
        working = null
        publish()
      })
    publish()
    return working
  }

  return {
    setEnabled(on) {
      if (on === enabled) return working ?? Promise.resolve()
      enabled = on
      apply()
      publish()
      if (!on) return Promise.resolve()
      return run(async () => {
        if (engine === null) await readSaved()
        apply()
        publish()
        if (updatedAt === null || listsAreOld(updatedAt, options.now())) await fetchFresh()
      })
    },
    update() {
      return enabled ? run(fetchFresh) : Promise.resolve()
    },
    state,
  }
}
