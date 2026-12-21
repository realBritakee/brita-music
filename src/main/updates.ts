import type { UpdateState } from '../shared/types.ts'

/** electron-updater's cancellation token: a check that finds a version hands one out for its download. */
export interface Cancellable {
  readonly cancelled: boolean
  cancel(): void
}

/** The part of electron-updater's `autoUpdater` that this module uses. A test can stand in for it. */
export interface UpdaterLike {
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown
  on(event: 'update-not-available', listener: () => void): unknown
  on(event: 'download-progress', listener: (info: { percent: number }) => void): unknown
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  checkForUpdates(): Promise<{ cancellationToken?: Cancellable } | null>
  downloadUpdate(token?: Cancellable): Promise<unknown>
  /** `isSilent` runs the installer without its own window; `isForceRunAfter` then starts the new version. */
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export const CHECK_FAILED = 'Kira Music could not look for updates. Check your internet connection and try again.'
export const NOT_INSTALLED = 'Updates are only checked in the installed program.'
export const DOWNLOAD_FAILED = 'The update could not be downloaded. Check your internet connection and try again.'

export interface Updates {
  state(): UpdateState
  /** The look at start: silent unless a newer version exists. */
  checkQuietly(): Promise<void>
  /** The look the person asked for: says "up to date" or why it failed. */
  check(): Promise<void>
  download(): Promise<void>
  /** Stops a running download; the version stays on offer. Does nothing at any other time. */
  cancel(): void
  /** Installs a downloaded version. `quiet` installs without the installer's window and starts the new version. */
  install(quiet?: boolean): void
}

/**
 * Looks for a newer version, downloads it only when told to, and reports every change of state.
 * Nothing is downloaded or installed by itself.
 */
export function createUpdates(updater: UpdaterLike, report: (state: UpdateState) => void): Updates {
  let current: UpdateState = { kind: 'idle' }
  /** True while a check that the person started is running; only then are "up to date" and errors shown. */
  let asked = false
  /** The token of the last check that found a version; cancelling it stops that version's download. */
  let token: Cancellable | undefined
  /** True from a cancel until the stopped download has ended, so its failure is not shown as a problem. */
  let cancelling = false

  const set = (next: UpdateState) => {
    current = next
    report(next)
  }
  const busy = () => current.kind === 'checking' || current.kind === 'downloading' || current.kind === 'ready'
  const versionOf = (): string => ('version' in current ? current.version : '')

  updater.on('update-available', (info) => set({ kind: 'available', version: info.version }))
  updater.on('update-not-available', () => set(asked ? { kind: 'none' } : { kind: 'idle' }))
  updater.on('download-progress', (info) => {
    if (current.kind !== 'downloading') return
    set({ kind: 'downloading', version: current.version, percent: Math.max(0, Math.min(100, Math.round(info.percent))) })
  })
  updater.on('update-downloaded', (info) => set({ kind: 'ready', version: info.version }))
  updater.on('error', (error) => console.error('The updater reported a problem', error))

  async function look(person: boolean): Promise<void> {
    if (busy()) return
    asked = person
    // A version found earlier stays on offer while the look for a newer one runs.
    const before = current
    if (person) set({ kind: 'checking' })
    try {
      const result = await updater.checkForUpdates()
      // `null` means the updater is switched off, which is the case in a program that is not installed.
      if (result === null) set(person ? { kind: 'error', message: NOT_INSTALLED } : before)
      else if (result.cancellationToken !== undefined) token = result.cancellationToken
    } catch (error) {
      console.error('Looking for updates failed', error)
      set(person ? { kind: 'error', message: CHECK_FAILED } : before.kind === 'available' ? before : { kind: 'idle' })
    } finally {
      asked = false
    }
  }

  async function freshToken(): Promise<void> {
    const result = await updater.checkForUpdates()
    token = result?.cancellationToken
  }

  return {
    state: () => current,
    checkQuietly: () => look(false),
    check: () => look(true),
    async download() {
      if (current.kind !== 'available') return
      const version = versionOf()
      try {
        // A cancelled token stops every download given it, so a download after a cancel needs a fresh look first.
        // That look reports the version as available again, so the download state is set after it.
        if (token === undefined || token.cancelled) await freshToken()
        set({ kind: 'downloading', version, percent: 0 })
        await updater.downloadUpdate(token)
      } catch (error) {
        if (cancelling) {
          cancelling = false
          return
        }
        console.error('Downloading the update failed', error)
        set({ kind: 'available', version, problem: DOWNLOAD_FAILED })
      }
    },
    cancel() {
      if (current.kind !== 'downloading' || token === undefined) return
      cancelling = true
      token.cancel()
      set({ kind: 'available', version: current.version })
    },
    install(quiet = false) {
      if (current.kind !== 'ready') return
      if (quiet) updater.quitAndInstall(true, true)
      else updater.quitAndInstall()
    },
  }
}

/** The start screen shows at least this long when there is nothing new, so it does not just flicker. */
export const START_SCREEN_MIN_MS = 1000
/** Windows may show the screen well after it was made; from then on it stays at least this long. */
export const START_SEEN_MIN_MS = 500
/** A screen that is still not visible after this no longer holds the app back. */
export const START_SEEN_LIMIT_MS = 3000
/** A look that takes longer than this (a slow or hanging connection) no longer holds the app back. */
export const START_LOOK_LIMIT_MS = 10000

export interface StartScreenDeps {
  showScreen(): void
  /** Resolves once the start screen is really visible. */
  screenSeen(): Promise<void>
  /** Closes the start screen without counting as the person's cross. */
  closeScreen(): void
  openApp(): void
  wait(ms: number): Promise<void>
  now(): number
}

export interface StartUpdate {
  /** Shows the start screen, looks for a new version and downloads and installs it, or opens the app. */
  run(): Promise<void>
  /** The person's cross (or Alt+F4): stops the update and opens the app. Does nothing once the app is open. */
  cross(): void
}

/**
 * The update at start with "Install updates automatically" on (Step 6g-2): a start screen before the main window.
 * A newer version is downloaded and installed, and the new version starts by itself; otherwise the app opens.
 */
export function createStartUpdate(updates: Updates, deps: StartScreenDeps): StartUpdate {
  /** True once the app was opened or the installer was started; nothing else may happen after that. */
  let done = false
  const openApp = (): void => {
    if (done) return
    done = true
    // The main window opens before the screen closes, so the app never has no window (which would quit it).
    deps.openApp()
    deps.closeScreen()
  }

  /** Keeps the screen for its short moment, counted from its making and from when it can be seen. */
  async function stayShort(started: number, seen: Promise<number>): Promise<void> {
    const seenAt = await Promise.race([seen, deps.wait(START_SEEN_LIMIT_MS).then(() => null)])
    if (done) return
    const now = deps.now()
    const seenRest = seenAt === null ? 0 : START_SEEN_MIN_MS - (now - seenAt)
    await deps.wait(Math.max(0, START_SCREEN_MIN_MS - (now - started), seenRest))
  }

  return {
    async run() {
      deps.showScreen()
      const started = deps.now()
      const seen = deps.screenSeen().then(() => deps.now())
      await Promise.race([updates.checkQuietly(), deps.wait(START_LOOK_LIMIT_MS)])
      if (done) return
      if (updates.state().kind !== 'available') {
        await stayShort(started, seen)
        openApp()
        return
      }
      await updates.download()
      if (done) return
      if (updates.state().kind !== 'ready') {
        openApp()
        return
      }
      done = true
      updates.install(true)
    },
    cross() {
      if (done) return
      updates.cancel()
      openApp()
    },
  }
}
