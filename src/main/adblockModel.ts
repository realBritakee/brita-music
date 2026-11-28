/** Lists older than this are fetched again when the app starts. */
export const LISTS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/** Where the library takes its filter lists from. */
export const LISTS_PREFIX = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets'

/** True when the saved lists should be fetched again. A date in the future (a wrong PC clock) counts as old. */
export function listsAreOld(updatedAt: number, now: number): boolean {
  const age = now - updatedAt
  return age < 0 || age > LISTS_MAX_AGE_MS
}

/** The address a list is fetched from. `testBase` (only the app check) replaces the real server. */
export function listAddress(url: string, testBase: string | undefined): string {
  if (testBase === undefined || !url.startsWith(LISTS_PREFIX)) return url
  return `${testBase}${url.slice(LISTS_PREFIX.length)}`
}
