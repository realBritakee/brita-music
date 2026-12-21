import type { Preferences } from '../../shared/types'

/** The sections of the settings page, in the order of its section list. */
export type SectionId = 'general' | 'library' | 'player' | 'downloads' | 'browser' | 'updates' | 'about'

export interface Section {
  id: SectionId
  title: string
  /** One line under the title. */
  line: string
  /** The choices "Restore defaults" sets back; none means the section has no such button. */
  restores: (keyof Preferences)[]
}

export const SECTIONS: Section[] = [
  { id: 'general', title: 'General', line: 'The look of Kira Music and what closing the window does.', restores: ['theme', 'closeToTray'] },
  { id: 'library', title: 'Library', line: 'The folders Kira Music reads your music and videos from.', restores: [] },
  { id: 'player', title: 'Player', line: 'How playing starts and what the buttons do.', restores: ['startPlaying', 'restartAfter', 'shuffleAtStart', 'repeatAtStart', 'equalLoudness'] },
  { id: 'downloads', title: 'Downloads', line: 'How songs and videos are saved.', restores: ['downloadsAtOnce', 'downloadMessage'] },
  { id: 'browser', title: 'Browser', line: 'The Browser page: its start page and ads.', restores: ['homePage', 'adBlock'] },
  { id: 'updates', title: 'Updates', line: 'New versions of Kira Music.', restores: ['autoUpdate'] },
  { id: 'about', title: 'About', line: 'The version and where Kira Music keeps its own notes.', restores: [] },
]

/** One setting the search can find: the id of its control, its section, its name and its line. */
export interface SettingEntry {
  id: string
  section: SectionId
  name: string
  line: string
}

export const SETTING_INDEX: SettingEntry[] = [
  { id: 'setting-theme', section: 'general', name: 'Theme', line: 'Kira Classic or Kira Pro; changes every page and the mini player at once.' },
  { id: 'setting-close', section: 'general', name: 'Keep playing in the tray when I close the window', line: 'Quit, or keep playing in the tray.' },
  { id: 'setting-music-folders', section: 'library', name: 'Music folders', line: 'Every folder inside a music folder becomes a playlist.' },
  { id: 'setting-video-folders', section: 'library', name: 'Video folders', line: 'The Videos page shows these folders.' },
  { id: 'setting-start', section: 'player', name: 'Play the last song when Kira Music starts', line: 'Wait until I press play, or continue with the last song.' },
  { id: 'setting-restart', section: 'player', name: 'The previous button restarts a song after', line: 'Before that time it goes back one song.' },
  { id: 'setting-shuffle', section: 'player', name: 'Shuffle at start', line: 'Like last time, always on or always off.' },
  { id: 'setting-repeat', section: 'player', name: 'Repeat at start', line: 'Like last time, off, the whole list or one song.' },
  { id: 'setting-loudness', section: 'player', name: 'Equal loudness', line: 'Loud songs are turned down to a common level.' },
  { id: 'setting-at-once', section: 'downloads', name: 'Downloads at the same time', line: 'The others wait on the Downloads page.' },
  { id: 'setting-download-message', section: 'downloads', name: 'Tell me when downloads are done', line: 'One Windows message when the whole queue has finished.' },
  { id: 'setting-home-page', section: 'browser', name: 'Start page', line: 'The page a new tab opens.' },
  { id: 'setting-adblock', section: 'browser', name: 'Block ads and trackers', line: 'Done by uBlock Origin.' },
  { id: 'setting-auto-update', section: 'updates', name: 'Install updates automatically', line: 'A new version is installed before Kira Music opens.' },
  { id: 'setting-check-updates', section: 'updates', name: 'Check for updates', line: 'Look for a new version now.' },
  { id: 'setting-version', section: 'about', name: 'Version', line: 'The version of Kira Music you have.' },
  { id: 'setting-data-folder', section: 'about', name: 'Your data', line: 'The folder with the list of your songs and these settings.' },
]

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '')

/**
 * The settings where every word of the query starts a word of the name, the line or the section title
 * ("ads" finds "Ads and trackers", not "Downloads"); empty for an empty query.
 */
export function searchSettings(query: string): SettingEntry[] {
  const words = wordsOf(query)
  if (words.length === 0) return []
  return SETTING_INDEX.filter((entry) => {
    const text = wordsOf(`${entry.name} ${entry.line} ${sectionById(entry.section).title}`)
    return words.every((word) => text.some((part) => part.startsWith(word)))
  })
}

/** The preferences with the given choices set back to their defaults; the others stay. */
export function restoredPreferences(prefs: Preferences, defaults: Preferences, keys: (keyof Preferences)[]): Preferences {
  const next = { ...prefs }
  for (const key of keys) Object.assign(next, { [key]: defaults[key] })
  return next
}

export function sectionById(id: SectionId): Section {
  return SECTIONS.find((section) => section.id === id) ?? SECTIONS[0]
}
