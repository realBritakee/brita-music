import path from 'node:path'

/** Kira Music was called Brita Music up to 0.4.7; its favorites, history and settings live in that folder. */
export const OLD_DATA_FOLDER = 'Brita Music'

/**
 * The data folder the app should use. Electron's default is named after the app ("Kira Music"); that one is
 * swapped for the old folder. A folder set before by a check or test (another name) is kept as it is.
 */
export function dataFolder(current: string, appName: string, appData: string): string {
  if (path.basename(current) !== appName) return current
  return path.join(appData, OLD_DATA_FOLDER)
}
