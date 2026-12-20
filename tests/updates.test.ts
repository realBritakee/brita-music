import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { CHECK_FAILED, createUpdates, DOWNLOAD_FAILED, firstLook, NOT_INSTALLED, type UpdaterLike } from '../src/main/updates.ts'
import type { UpdateState } from '../src/shared/types.ts'

/** Stands in for electron-updater's cancellation token. */
class FakeToken {
  cancelled = false
  cancel(): void {
    this.cancelled = true
  }
}

/** Stands in for electron-updater: it emits the same events, in the same order, as the real one. */
class FakeUpdater extends EventEmitter {
  latest: string | null = null
  checkError: Error | null = null
  downloadError: Error | null = null
  disabled = false
  checks = 0
  downloads = 0
  installs = 0
  percents = [30, 60.4, 100]
  /** The tokens handed out by checks that found a version, and the one each download got. */
  tokens: FakeToken[] = []
  given: Array<FakeToken | undefined> = []
  /** When set, a download stops after its first progress report and waits for this to be called. */
  hold: (() => void) | null = null
  holding = false

  async checkForUpdates(): Promise<unknown> {
    this.checks++
    if (this.disabled) return null
    if (this.checkError !== null) {
      this.emit('error', this.checkError)
      throw this.checkError
    }
    if (this.latest === null) {
      this.emit('update-not-available')
      return {}
    }
    this.emit('update-available', { version: this.latest })
    const token = new FakeToken()
    this.tokens.push(token)
    return { cancellationToken: token }
  }

  async downloadUpdate(token?: FakeToken): Promise<unknown> {
    this.downloads++
    this.given.push(token)
    if (token?.cancelled) throw new Error('cancelled')
    if (this.downloadError !== null) {
      this.emit('error', this.downloadError)
      throw this.downloadError
    }
    if (this.holding) {
      this.emit('download-progress', { percent: 40 })
      await new Promise<void>((resolve) => { this.hold = resolve })
      // The real updater rejects a cancelled download with a CancellationError and emits no "error".
      if (token?.cancelled) throw new Error('cancelled')
    }
    for (const percent of this.percents) this.emit('download-progress', { percent })
    this.emit('update-downloaded', { version: this.latest })
    return []
  }

  quitAndInstall(): void {
    this.installs++
  }
}

function setup() {
  const updater = new FakeUpdater()
  const seen: UpdateState[] = []
  const updates = createUpdates(updater as unknown as UpdaterLike, (state) => seen.push(state))
  return { updater, seen, updates }
}

test('a look at start that finds a newer version offers it and downloads nothing', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  await updates.checkQuietly()
  assert.deepEqual(updates.state(), { kind: 'available', version: '0.3.0' })
  assert.equal(updater.downloads, 0)
  assert.equal(updater.installs, 0)
})

test('a look at start stays silent when there is nothing new or when it fails', async () => {
  const { updater, seen, updates } = setup()
  await updates.checkQuietly()
  updater.checkError = new Error('getaddrinfo ENOTFOUND github.com')
  await updates.checkQuietly()
  assert.equal(updates.state().kind, 'idle')
  assert.equal(seen.every((state) => state.kind === 'idle'), true)
})

test('a check the person asked for says "up to date" or gives a plain reason without technical text', async () => {
  const { updater, updates } = setup()
  await updates.check()
  assert.deepEqual(updates.state(), { kind: 'none' })

  updater.checkError = new Error('getaddrinfo ENOTFOUND github.com')
  await updates.check()
  assert.deepEqual(updates.state(), { kind: 'error', message: CHECK_FAILED })
  assert.equal(CHECK_FAILED.includes('ENOTFOUND'), false)
})

test('a program that is not installed says so only when asked', async () => {
  const { updater, updates } = setup()
  updater.disabled = true
  await updates.checkQuietly()
  assert.equal(updates.state().kind, 'idle')
  await updates.check()
  assert.deepEqual(updates.state(), { kind: 'error', message: NOT_INSTALLED })
})

test('a check shows "checking" first', async () => {
  const { updater, seen, updates } = setup()
  updater.latest = '0.3.0'
  await updates.check()
  assert.deepEqual(seen.map((state) => state.kind), ['checking', 'available'])
})

test('download reports progress, then ready, and install needs the ready state', async () => {
  const { updater, seen, updates } = setup()
  updater.latest = '0.3.0'
  updates.install()
  assert.equal(updater.installs, 0)
  await updates.download()
  assert.equal(updater.downloads, 0, 'nothing is offered yet, so nothing downloads')

  await updates.checkQuietly()
  updates.install()
  assert.equal(updater.installs, 0, 'an offer alone cannot install')
  await updates.download()
  assert.deepEqual(
    seen.map((state) => (state.kind === 'downloading' ? `downloading ${state.percent}` : state.kind)),
    ['available', 'downloading 0', 'downloading 30', 'downloading 60', 'downloading 100', 'ready'],
  )
  assert.deepEqual(updates.state(), { kind: 'ready', version: '0.3.0' })
  updates.install()
  assert.equal(updater.installs, 1)
})

test('a failed download keeps the version on offer with a plain problem, and it can be tried again', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  await updates.checkQuietly()
  updater.downloadError = new Error('net::ERR_INTERNET_DISCONNECTED')
  await updates.download()
  assert.deepEqual(updates.state(), { kind: 'available', version: '0.3.0', problem: DOWNLOAD_FAILED })

  updater.downloadError = null
  await updates.download()
  assert.deepEqual(updates.state(), { kind: 'ready', version: '0.3.0' })
})

test('a new look is ignored while a download runs or waits for the restart', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  await updates.checkQuietly()
  await updates.download()
  const checks = updater.checks
  await updates.check()
  await updates.checkQuietly()
  assert.equal(updater.checks, checks)
  assert.equal(updates.state().kind, 'ready')
})

test('progress outside 0 to 100 is kept in range and ignored when nothing downloads', async () => {
  const { updater, seen, updates } = setup()
  updater.latest = '0.3.0'
  updater.percents = [-5, 140]
  updater.emit('download-progress', { percent: 50 })
  assert.equal(seen.length, 0)
  await updates.checkQuietly()
  await updates.download()
  const percents = seen.flatMap((state) => (state.kind === 'downloading' ? [state.percent] : []))
  assert.deepEqual(percents, [0, 0, 100])
})

test('a download gets the token of the check that found the version', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  await updates.checkQuietly()
  await updates.download()
  assert.equal(updater.given[0], updater.tokens[0])
})

test('cancel stops a running download, keeps the version on offer without a problem, and nothing is ready', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  updater.holding = true
  await updates.checkQuietly()
  const running = updates.download()
  await Promise.resolve()
  assert.deepEqual(updates.state(), { kind: 'downloading', version: '0.3.0', percent: 40 })
  updates.cancel()
  assert.equal(updater.tokens[0]?.cancelled, true)
  assert.deepEqual(updates.state(), { kind: 'available', version: '0.3.0' })
  updater.hold?.()
  await running
  assert.deepEqual(updates.state(), { kind: 'available', version: '0.3.0' })
  updates.install()
  assert.equal(updater.installs, 0)
})

test('cancel does nothing unless a download runs', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  updates.cancel()
  await updates.checkQuietly()
  updates.cancel()
  assert.equal(updater.tokens[0]?.cancelled, false)
  await updates.download()
  updates.cancel()
  assert.deepEqual(updates.state(), { kind: 'ready', version: '0.3.0' })
})

test('a download after a cancel looks again for a fresh token and completes', async () => {
  const { updater, updates } = setup()
  updater.latest = '0.3.0'
  updater.holding = true
  await updates.checkQuietly()
  const running = updates.download()
  await Promise.resolve()
  updates.cancel()
  updater.hold?.()
  await running
  updater.holding = false
  await updates.download()
  assert.equal(updater.tokens.length, 2)
  assert.equal(updater.given.at(-1), updater.tokens[1])
  assert.deepEqual(updates.state(), { kind: 'ready', version: '0.3.0' })
})

test('the look at start downloads by itself and opens the window only with the setting on and a new version', async () => {
  const off = setup()
  off.updater.latest = '0.3.0'
  let shown = 0
  await firstLook(off.updates, () => false, () => shown++)
  assert.equal(shown, 0)
  assert.equal(off.updater.downloads, 0)
  assert.deepEqual(off.updates.state(), { kind: 'available', version: '0.3.0' })

  const nothing = setup()
  await firstLook(nothing.updates, () => true, () => shown++)
  assert.equal(shown, 0)
  assert.equal(nothing.updater.downloads, 0)

  const on = setup()
  on.updater.latest = '0.3.0'
  await firstLook(on.updates, () => true, () => shown++)
  assert.equal(shown, 1)
  assert.equal(on.updater.downloads, 1)
  assert.deepEqual(on.updates.state(), { kind: 'ready', version: '0.3.0' })
  assert.equal(on.updater.installs, 0, 'installing still waits for Restart')
})
