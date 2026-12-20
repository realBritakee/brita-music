// Folder names Windows accepts. Used by the main process and the collector page.

const FORBIDDEN_IN_NAMES = /[<>:"/\\|?*\u0000-\u001f]/g
const RESERVED_NAMES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i

/**
 * A name as a folder name Windows accepts: forbidden signs become spaces, at most 100 characters, no dots or spaces
 * at the end. Null when nothing usable is left.
 */
export function ownFolderName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(FORBIDDEN_IN_NAMES, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '')
  return clean === '' || RESERVED_NAMES.test(clean) ? null : clean
}
