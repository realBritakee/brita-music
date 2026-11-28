// Gets uBlock Origin into the app's data folder, and switches it on and off.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { hasFingerprint, patchBackgroundPage, SHIM_NAME, UNPACKED_NAME, type Release } from './ublockModel.ts'
import type { AdblockState } from '../shared/types.ts'

const NOT_FETCHED = 'Could not get uBlock Origin. Nothing is blocked. Check your internet connection and press “Try again”.'
const WRONG_FILE = 'The downloaded uBlock Origin was not the expected file, so it was not used. Nothing is blocked.'
const NOT_STARTED = 'uBlock Origin could not be started. Nothing is blocked.'

/** A problem with plain words for the person. */
class Problem extends Error {}

export interface InstallOptions {
  /** The app's own folder for uBlock. */
  folder: string
  /** The text of the stand-in script. */
  shim: string
  release: Release
  fetchBytes(url: string): Promise<Uint8Array>
  unpack(zip: string, into: string): Promise<void>
}

/** The version of the extension in a folder, or null when there is none to use. */
async function versionIn(folder: string): Promise<string | null> {
  try {
    const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8')) as { version?: unknown }
    return typeof manifest.version === 'string' ? manifest.version : null
  } catch (error) {
    // No folder yet is normal. A damaged one is simply fetched again.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Could not read the installed uBlock', error)
    return null
  }
}

async function patch(folder: string, shim: string): Promise<void> {
  const page = path.join(folder, 'background.html')
  const html = await readFile(page, 'utf8')
  // Written every time, so a newer app brings its newer stand-ins.
  await writeFile(path.join(folder, SHIM_NAME), shim)
  const patched = patchBackgroundPage(html)
  if (patched !== html) await writeFile(page, patched)
}

async function fetchRelease(options: InstallOptions): Promise<Uint8Array> {
  let data: Uint8Array
  try {
    data = await options.fetchBytes(options.release.url)
  } catch (error) {
    console.error('Could not fetch uBlock Origin', error)
    throw new Problem(NOT_FETCHED)
  }
  if (!hasFingerprint(data, options.release.sha256)) throw new Problem(WRONG_FILE)
  return data
}

/** Fetches, checks and unpacks beside the old folder, which is replaced only when everything worked. */
async function replace(options: InstallOptions, target: string): Promise<void> {
  const temp = path.join(options.folder, 'tmp')
  await rm(temp, { recursive: true, force: true })
  await mkdir(temp, { recursive: true })
  try {
    const zip = path.join(temp, 'ublock.zip')
    await writeFile(zip, await fetchRelease(options))
    await options.unpack(zip, temp)
    const unpacked = path.join(temp, UNPACKED_NAME)
    if ((await versionIn(unpacked)) !== options.release.version) throw new Error('The release file does not hold the expected version')
    await patch(unpacked, options.shim)
    await rm(target, { recursive: true, force: true })
    await rename(unpacked, target)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

/** The folder of a ready uBlock Origin, fetched first when it is missing or another version. */
export async function installUblock(options: InstallOptions): Promise<string> {
  // The extension's folder keeps its name across versions: uBlock's own settings belong to that path.
  const target = path.join(options.folder, 'extension')
  if ((await versionIn(target)) === options.release.version) await patch(target, options.shim)
  else await replace(options, target)
  return target
}

export interface BlockerOptions {
  version: string
  install(): Promise<string>
  /** Starts the extension in the browser's session. */
  load(folder: string): Promise<void>
  unload(): void
  report(state: AdblockState): void
}

export interface Blocker {
  /** Switches blocking on or off. Switching on gets uBlock first when it is not there. */
  setEnabled(on: boolean): Promise<void>
  /** Tries again because the person asked. */
  retry(): Promise<void>
  state(): AdblockState
}

export function createBlocker(options: BlockerOptions): Blocker {
  let enabled = false
  let loaded = false
  let problem: string | null = null
  let working: Promise<void> | null = null

  function state(): AdblockState {
    return { enabled, blocking: loaded, working: working !== null, version: options.version, problem }
  }

  const publish = (): void => options.report(state())

  function drop(): void {
    if (!loaded) return
    options.unload()
    loaded = false
  }

  async function start(): Promise<void> {
    problem = null
    const folder = await options.install()
    // Switched off again while it was being fetched.
    if (!enabled) return
    await options.load(folder)
    loaded = true
    if (!enabled) drop()
  }

  /** One start at a time; a second request joins the running one. */
  function run(): Promise<void> {
    if (working !== null) return working
    working = start()
      .catch((error: unknown) => {
        console.error('The ad blocker failed', error)
        problem = error instanceof Problem ? error.message : NOT_STARTED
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
      if (on) return run()
      drop()
      problem = null
      publish()
      return Promise.resolve()
    },
    retry: () => (enabled && !loaded ? run() : Promise.resolve()),
    state,
  }
}
