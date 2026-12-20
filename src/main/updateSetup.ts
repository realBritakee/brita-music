import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { createUpdates, type Updates } from './updates.ts'
import type { UpdateState } from '../shared/types.ts'

/** The installed program waits a moment after start, so the window and the library come first. */
const FIRST_LOOK_AFTER_MS = 5000

/**
 * A test run (never the installed program) can look at a local folder instead of GitHub: set
 * BRITA_UPDATE_URL to a folder served over http that holds `latest.yml` and the installer.
 * The installed program ignores this and reads the GitHub entry that electron-builder wrote into it.
 */
function useTestFeed(): boolean {
  const url = process.env['BRITA_UPDATE_URL']
  if (app.isPackaged || url === undefined || url === '') return false
  const config = path.join(app.getPath('userData'), 'dev-app-update.yml')
  writeFileSync(config, `provider: generic\nurl: ${url}\nupdaterCacheDirName: brita-music-updater-test\n`)
  autoUpdater.forceDevUpdateConfig = true
  autoUpdater.updateConfigPath = config
  return true
}

export interface UpdateSetup {
  updates: Updates
  /** True in the installed program (or a test run with a local feed): only there can a look run. */
  canLook: boolean
  /** The quiet look at start with the setting off: a newer version shows the banner, nothing more. */
  lookLater(): void
}

/** Sets up the update check; `report` receives every new state. */
export function startUpdates(report: (state: UpdateState) => void): UpdateSetup {
  // Nothing may download by electron-updater's own choice; installing happens only on the app's own call.
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.autoRunAppAfterInstall = true
  const testFeed = useTestFeed()
  const updates = createUpdates(autoUpdater, report)
  const canLook = app.isPackaged || testFeed
  const lookLater = (): void => {
    if (!canLook) return
    setTimeout(() => {
      updates.checkQuietly().catch((error: unknown) => console.error('The update look at start failed', error))
    }, testFeed ? 0 : FIRST_LOOK_AFTER_MS)
  }
  return { updates, canLook, lookLater }
}
