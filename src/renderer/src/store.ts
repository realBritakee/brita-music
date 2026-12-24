import { create } from 'zustand'
import { DEFAULT_DOWNLOADS_AT_ONCE, DEFAULT_RESTART_AFTER } from '../../shared/choices'
import { createDeck } from './deck'
import type { CreateResult, Library, MediaKey, Play, Preferences, Progress, RepeatMode, Settings, Song, UpdateState, VideoState } from '../../shared/types'
import { FAVORITES_VIEW, onlyFavorites, toggled } from './favorites'
import { heardBetween, mostPlayedSongs, MOST_VIEW, recentSongs, RECENT_VIEW, recordPlay, secondsToCount } from './history'
import { listOutputs, pickOutput, type OutputDevice } from './output'
import { repeatAtStart, restartsSong, shuffleAtStart } from './prefs'
import { isInsideAny, neighbour, placeAfter, placeLast, shuffled, upcoming, without } from './queue'
import { filterSongs, nextSort, sortSongs, type Sort, type SortKey } from './search'
import { restoredPreferences } from './settingsSections'
import { foldedAfter } from './sidebar'
import { isVideoExt } from '../../shared/videos'
import { fadeFactor, FADE_SECONDS, secondsLeft, sleepAfter, SLEEP_OFF, type SleepTimer } from './sleep'

/** "all" shows every song; FAVORITES_VIEW, RECENT_VIEW and MOST_VIEW are the automatic lists; any other value is the key of a playlist. */
export type View = 'all' | string

/** The two screens of the window: the song list, or the settings. */
/** `download` is the Browser page; `transfers` is the Downloads page. */
export type Page = 'library' | 'videos' | 'settings' | 'download' | 'collector' | 'transfers'

const EMPTY_LIBRARY: Library = { folders: [], playlists: [], songs: [], unreadable: [], missing: [] }
const DEFAULT_PREFERENCES: Preferences = { startPlaying: false, restartAfter: DEFAULT_RESTART_AFTER, shuffleAtStart: 'remember', repeatAtStart: 'remember', closeToTray: false, adBlock: true, downloadsAtOnce: DEFAULT_DOWNLOADS_AT_ONCE, downloadMessage: true, homePage: '', autoCollect: false, autoUpdate: false, theme: 'classic', equalLoudness: false }
const NOTICE_SECONDS = 8
const OPEN_NEW_PLAYLIST_SECONDS = 15
/** The queue panel lists at most this many songs; a library of 20,000 songs must not become 20,000 rows. */
const QUEUE_SHOWN = 200

/**
 * The player for songs and music videos (a video element plays sound files too). There are two elements that take
 * turns (see deck.ts); `audio` is the one in use. Both sit in one box, which waits in a hidden place and which the
 * video area borrows while a music video plays; moving it does not stop it.
 */
const deck = createDeck(document.createElement('video'), document.createElement('video'))
let audio = deck.current()
const picture = document.createElement('div')
picture.className = 'video-picture'
picture.append(...deck.all)
const parking = document.createElement('div')
parking.hidden = true
parking.append(picture)
document.body.append(parking)
/** The next song is made ready this many seconds before the current one ends. */
const READY_AHEAD = 15

/** Shows the player's picture inside `host`. Returns the function that puts it back out of sight. */
export function showPictureIn(host: HTMLElement): () => void {
  host.append(picture)
  return () => parking.append(picture)
}

/** Shows the music video over the whole screen. */
export function pictureFullScreen(): void {
  picture.requestFullscreen().catch((error: unknown) => console.error('Full screen failed', error))
}

let gotFreshLibrary = false

/** Paths in the order of the list the person started from. */
let queue: string[] = []
/** Paths in the order they play: the queue, or a shuffled copy of it. */
let order: string[] = []
/** The song of the last session, loaded as soon as the library knows it. */
let restorePath: string | null = null
let settingsReady = false
/** True once the saved favorites were read. Before that, a heart is not written to disk, so nothing saved can be lost. */
let favoritesReady = false
/** True once the saved play history was read. Before that, a play is not written to disk, so nothing saved can be lost. */
let historyReady = false
/** Seconds of the current song that were really heard (a jump forward does not count), and whether the song already counted as played. */
let heard = 0
let counted = false
/** The playing time at the last update, to measure the step to the next one. */
let lastTime = 0
/** True while the current song was started by the player itself (the song before it ended or failed). */
let automatic = false
let skips = 0
/** A playlist the person just made: shown as soon as the library lists it. */
let openNext: { key: string; until: number } | null = null
/** Videos of video folders the player was given (they are not in the library), by path. */
const extraSongs = new Map<string, Song>()
let saveTimer: ReturnType<typeof setTimeout> | undefined
let noticeTimer: ReturnType<typeof setTimeout> | undefined

/** After a new library arrives, the playing song gets its newly read details. */
function refreshed(current: Song | null, library: Library): Song | null {
  if (current === null) return null
  return library.songs.find((song) => song.path === current.path) ?? current
}

interface MusicState {
  library: Library
  page: Page
  /** True while the sidebar shows icons only. */
  sideFolded: boolean
  /** True while the person has put the music video's picture away (the video keeps playing). */
  pictureHidden: boolean
  /** The folders of the Videos page; the first one gets downloaded music videos. */
  videoFolders: string[]
  /** The folder the Videos page shows, or null for its start (the video folders). */
  videoFolder: string | null
  /** True while the Videos page shows the playing video large. */
  stageOpen: boolean
  /** What the person chose on the settings page. */
  prefs: Preferences
  view: View
  /** What is typed in the search box; it filters the list on screen. */
  query: string
  /** The column the list is sorted by; null is the order of the folders. */
  sort: Sort
  /** True from asking for the library until the first fresh one arrives. */
  loading: boolean
  /** How far reading song details has come; null when nothing is being read. */
  progress: Progress | null
  libraryError: string | null
  current: Song | null
  /** Which player the bar, the media keys and the taskbar buttons control: the music, or the video in the Browser page. */
  source: 'music' | 'video'
  /** The video in the browser, or null when there is none. */
  video: VideoState | null
  playing: boolean
  time: number
  duration: number
  playError: string | null
  /** A short remark such as "Skipped a song"; it disappears by itself. */
  notice: string | null
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  /** True while the "Playing next" panel is open. */
  queueOpen: boolean
  /** The first songs that play after the current one, in the order they will play. */
  upcoming: Song[]
  /** How many songs play after the current one (can be more than `upcoming` holds). */
  upcomingCount: number
  /** Where the check for a new version stands. */
  update: UpdateState
  /** The version whose message the person closed with "Later"; the message does not come back for it. */
  laterVersion: string | null
  /** The sound outputs of the PC; the first one is the system default. */
  outputs: OutputDevice[]
  /** The output in use: a device id, or '' for the system default. */
  outputId: string
  /** True while the list of sound outputs is open. */
  outputOpen: boolean
  /** Paths of the songs with a heart. */
  favorites: string[]
  /** How often each song was played, and when last. */
  plays: Play[]
  /** The sleep timer. It is never saved: after a restart it is off. */
  sleep: SleepTimer
  /** Seconds until a timed sleep ends (0 when the timer is off or counts songs). */
  sleepLeft: number
  start(): Promise<void>
  /** Starts the sleep timer: a number of minutes, or 'song' for the end of the song that plays. null cancels it. */
  setSleep(choice: number | 'song' | null): void
  /** Gives a song a heart, or takes it away again. */
  toggleFavorite(path: string): void
  /** Opens or closes the list of sound outputs (looking at the connected devices again when it opens). */
  toggleOutputList(): void
  closeOutputList(): void
  /** Plays through this output from now on ('' is the system default). */
  setOutput(id: string): Promise<void>
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  /** Hides the update message for this version. */
  postponeUpdate(): void
  addFolder(): Promise<void>
  removeFolder(folder: string): Promise<void>
  /** Handles files or folders dropped on the window: onto a playlist (its key) they are copied there, elsewhere folders are added. */
  dropFiles(files: File[], playlist: string | null): Promise<void>
  /** Makes a new folder in a music folder; on success the new, empty playlist is shown. */
  createPlaylist(folder: string, name: string): Promise<CreateResult>
  /** Shows the song list or the settings. */
  setPage(page: Page): void
  /** The sidebar button: folds the sidebar to icons, or opens it again. */
  toggleSide(): void
  /** Hides the music video's picture, or shows it again. */
  togglePicture(): void
  addVideoFolder(): Promise<void>
  removeVideoFolder(folder: string): Promise<void>
  /** Shows a folder on the Videos page (null: the list of video folders). */
  openVideoFolder(folder: string | null): void
  /** Plays a video of a video folder large on the Videos page; next plays the next video of `list`, in its order. */
  playVideo(video: Song, list: Song[]): void
  /** Puts the large picture of the Videos page away; the video keeps playing. */
  closeStage(): void
  setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void
  /** "Restore defaults" of a settings section: these choices go back to how the app came. */
  restoreDefaults(keys: (keyof Preferences)[]): void
  setView(view: View): void
  setQuery(query: string): void
  /** A click on a column title: A to Z, then Z to A, then the folder order again. */
  toggleSort(key: SortKey): void
  /** Plays a song; the songs after it are the rest of `list`. */
  playFrom(song: Song, list: Song[]): void
  /** Plays a whole list: in order from its first song, or shuffled from a random one. Sets the shuffle button to match. */
  playList(list: Song[], shuffle: boolean): void
  togglePlay(): void
  next(): void
  previous(): void
  seek(seconds: number): void
  setVolume(volume: number): void
  toggleMute(): void
  toggleShuffle(): void
  cycleRepeat(): void
  toggleQueue(): void
  /** Takes a song out of the play order; it is skipped. */
  removeFromQueue(path: string): void
  /** Moves a song to play right after the current one. */
  playNext(path: string): void
  /** Moves a song to the end of the play order. */
  addToQueue(path: string): void
  /** Opens Windows Explorer with the song's file selected. */
  revealSong(path: string): Promise<void>
  copyPath(path: string): Promise<void>
  /** "Download again" of a song the app saved: the new file replaces it once complete, on the Downloads page. */
  downloadAgain(path: string): Promise<void>
  /** Shows every song of an artist or album: all songs, with the search box filled in. */
  goTo(value: string): void
}

export const useMusic = create<MusicState>((set, get) => ({
  library: EMPTY_LIBRARY,
  page: 'library',
  sideFolded: false,
  pictureHidden: false,
  videoFolders: [],
  videoFolder: null,
  stageOpen: false,
  prefs: DEFAULT_PREFERENCES,
  view: 'all',
  query: '',
  sort: null,
  loading: false,
  progress: null,
  libraryError: null,
  current: null,
  source: 'music',
  video: null,
  playing: false,
  time: 0,
  duration: 0,
  playError: null,
  notice: null,
  volume: 1,
  muted: false,
  shuffle: false,
  repeat: 'off',
  queueOpen: false,
  upcoming: [],
  upcomingCount: 0,
  update: { kind: 'idle' },
  laterVersion: null,
  outputs: [{ id: '', label: 'System default' }],
  outputId: '',
  outputOpen: false,
  favorites: [],
  plays: [],
  sleep: SLEEP_OFF,
  sleepLeft: 0,

  setSleep(choice) {
    clearSleep()
    if (choice === null) return
    if (choice === 'song') {
      useMusic.setState({ sleep: { kind: 'song' } })
      return
    }
    const timer = sleepAfter(choice, Date.now())
    useMusic.setState({ sleep: timer, sleepLeft: secondsLeft(timer.endsAt, Date.now()) })
    sleepTick = setInterval(tickSleep, SLEEP_TICK_MS)
  },

  async start() {
    await restoreSettings()
    await restoreFavorites()
    await restorePlays()
    watchOutputs()
    void restoreVideoFolders()
    window.brita.onUpdate((update) => set({ update }))
    window.brita.updateState().then((update) => set((state) => (state.update.kind === 'idle' ? { update } : {}))).catch((error: unknown) => console.error('Could not read the update state', error))
    window.brita.onMediaKey(handleMediaKey)
    window.brita.onVideo(handleVideo)
    window.brita.onNotice(showNotice)
    // A song that could not be measured before gets its level as soon as ffmpeg is there.
    window.brita.onFfmpeg((ffmpeg) => {
      if (ffmpeg.kind === 'ready') void levelSong()
    })
    window.brita.onLibrary((library) => {
      gotFreshLibrary = true
      set((state) => ({ library, loading: false, current: refreshed(state.current, library) }))
      afterLibrary(library)
      publishUpcoming()
    })
    window.brita.onProgress((progress) => set({ progress }))
    try {
      const library = await window.brita.loadLibrary()
      if (gotFreshLibrary) return
      set({ library, loading: library.folders.length > 0 })
      afterLibrary(library)
    } catch (error) {
      console.error('Loading the library failed', error)
      set({ libraryError: 'The music library could not be loaded.' })
    }
  },

  toggleFavorite(path) {
    const favorites = toggled(get().favorites, path)
    set({ favorites })
    if (!favoritesReady) {
      showNotice('Your favorites could not be loaded, so this heart is not saved.')
      return
    }
    window.brita.saveFavorites(favorites)
  },

  toggleOutputList() {
    const open = !get().outputOpen
    set({ outputOpen: open })
    if (open) void refreshOutputs()
  },

  closeOutputList() {
    set({ outputOpen: false })
  },

  async setOutput(id) {
    set({ outputOpen: false })
    await switchOutput(id, 'That sound output could not be used. Playing through the system default.')
  },

  async checkForUpdates() {
    await window.brita.checkForUpdates()
  },

  async downloadUpdate() {
    await window.brita.downloadUpdate()
  },

  async installUpdate() {
    await window.brita.installUpdate()
  },

  postponeUpdate() {
    const { update } = get()
    if ('version' in update) set({ laterVersion: update.version })
  },

  async addFolder() {
    set({ loading: true, libraryError: null })
    try {
      const chosen = await window.brita.addFolder()
      if (!chosen) set({ loading: false })
    } catch (error) {
      console.error('Adding a folder failed', error)
      set({ loading: false, libraryError: 'That folder could not be added. Try another one.' })
    }
  },

  async removeFolder(folder) {
    set({ libraryError: null })
    try {
      await window.brita.removeFolder(folder)
    } catch (error) {
      console.error('Removing a folder failed', error)
      set({ libraryError: 'That folder could not be removed.' })
    }
  },

  async dropFiles(files, playlist) {
    let paths: string[] = []
    try {
      paths = window.brita.pathsOf(files)
    } catch (error) {
      console.error('Reading the dropped files failed', error)
    }
    if (paths.length === 0) {
      showNotice('Nothing could be read from that drop. Drop files or folders from Windows Explorer.')
      return
    }
    try {
      const result = await window.brita.dropItems(paths, playlist)
      if (result.added > 0) set({ loading: true, libraryError: null })
      showNotice(result.message)
    } catch (error) {
      console.error('Handling the drop failed', error)
      set({ loading: false })
      showNotice('The drop could not be handled.')
    }
  },

  async createPlaylist(folder, name) {
    try {
      const result = await window.brita.createPlaylist(folder, name)
      if (result.ok) {
        openNext = { key: result.name.toLowerCase(), until: Date.now() + OPEN_NEW_PLAYLIST_SECONDS * 1000 }
        afterLibrary(get().library)
      }
      return result
    } catch (error) {
      console.error('Creating a playlist failed', error)
      return { ok: false, message: 'The playlist could not be created.' }
    }
  },

  setPage(page) {
    const { page: from, sideFolded } = get()
    set({ page, sideFolded: foldedAfter(from, page, sideFolded) })
  },

  toggleSide() {
    set({ sideFolded: !get().sideFolded })
  },

  togglePicture() {
    set({ pictureHidden: !get().pictureHidden })
  },

  async addVideoFolder() {
    try {
      const folders = await window.brita.addVideoFolder()
      if (folders !== null) set({ videoFolders: folders })
    } catch (error) {
      console.error('Adding a video folder failed', error)
      showNotice('That video folder could not be added. Try another one.')
    }
  },

  async removeVideoFolder(folder) {
    try {
      const videoFolders = await window.brita.removeVideoFolder(folder)
      const shown = get().videoFolder
      const gone = shown !== null && !isInsideAny(shown, videoFolders) && !videoFolders.includes(shown)
      set({ videoFolders, ...(gone ? { videoFolder: null } : {}) })
      const current = get().current
      if (current !== null && extraSongs.has(current.path) && !isInsideAny(current.path, videoFolders)) stopPlayback()
    } catch (error) {
      console.error('Removing a video folder failed', error)
      showNotice('That video folder could not be removed.')
    }
  },

  openVideoFolder(folder) {
    set({ videoFolder: folder })
  },

  playVideo(video, list) {
    for (const item of list) extraSongs.set(item.path, item)
    extraSongs.set(video.path, video)
    // A folder of videos plays in its order, also while shuffle is on for the music.
    queue = list.map((item) => item.path)
    order = queue
    set({ stageOpen: true, pictureHidden: false })
    load(video, true, false)
  },

  closeStage() {
    set({ stageOpen: false })
  },

  setPreference(key, value) {
    set({ prefs: { ...get().prefs, [key]: value } })
    // Auto collect must stop (or start) the moment the button shows it, not after the usual short wait; a theme
    // reaches the mini player and the download menu at once too.
    if ((key === 'autoCollect' || key === 'theme') && settingsReady) flushSettings()
    else saveSoon()
  },

  restoreDefaults(keys) {
    set({ prefs: restoredPreferences(get().prefs, DEFAULT_PREFERENCES, keys) })
    if (settingsReady) flushSettings()
  },

  setView(view) {
    // A search belongs to the list it was typed in. Picking a list also leaves the settings.
    const { page: from, sideFolded } = get()
    set({ view, query: '', page: 'library', sideFolded: foldedAfter(from, 'library', sideFolded) })
  },

  setQuery(query) {
    set({ query })
  },

  toggleSort(key) {
    set({ sort: nextSort(get().sort, key) })
  },

  playFrom(song, list) {
    setQueue(list.map((item) => item.path), song.path)
    load(song, true, false)
  },

  playList(list, shuffle) {
    if (list.length === 0) return
    const first = shuffle ? list[Math.floor(Math.random() * list.length)] : list[0]
    set({ shuffle })
    setQueue(list.map((item) => item.path), first.path)
    load(first, true, false)
    saveSoon()
  },

  togglePlay() {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'toggle' })
      return
    }
    const { current, playing, playError } = get()
    if (current === null || playError !== null) return
    if (playing) audio.pause()
    else startPlayback()
  },

  next() {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'next' })
      return
    }
    const song = step(1)
    if (song !== null) load(song, true, false)
  },

  previous() {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'previous' })
      return
    }
    if (get().current === null) return
    if (restartsSong(audio.currentTime, get().prefs.restartAfter)) {
      get().seek(0)
      return
    }
    const song = step(-1)
    if (song === null) get().seek(0)
    else load(song, true, false)
  },

  seek(seconds) {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'seek', seconds })
      return
    }
    audio.currentTime = seconds
    lastTime = seconds
    set({ time: seconds })
  },

  setVolume(volume) {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'volume', volume })
      return
    }
    const clamped = Math.min(Math.max(volume, 0), 1)
    if (clamped > 0) audio.muted = false
    set({ volume: clamped, muted: audio.muted })
    applyVolume()
    saveSoon()
  },

  toggleMute() {
    if (onVideo()) {
      window.brita.controlVideo({ type: 'mute' })
      return
    }
    const volume = audio.muted && get().volume === 0 ? 0.5 : get().volume
    audio.muted = !audio.muted
    set({ muted: audio.muted, volume })
    applyVolume()
    saveSoon()
  },

  toggleShuffle() {
    const shuffle = !get().shuffle
    set({ shuffle })
    order = shuffle ? shuffled(queue, get().current?.path ?? null) : queue
    publishUpcoming()
    saveSoon()
  },

  cycleRepeat() {
    const next: Record<RepeatMode, RepeatMode> = { off: 'all', all: 'one', one: 'off' }
    set({ repeat: next[get().repeat] })
    saveSoon()
  },

  toggleQueue() {
    set({ queueOpen: !get().queueOpen })
  },

  removeFromQueue(path) {
    if (get().current?.path === path) return
    ensureQueue()
    queue = without(queue, path)
    order = without(order, path)
    publishUpcoming()
  },

  playNext(path) {
    const current = get().current
    if (current === null || current.path === path) return
    ensureQueue()
    queue = placeAfter(queue, path, current.path)
    order = placeAfter(order, path, current.path)
    publishUpcoming()
  },

  addToQueue(path) {
    const current = get().current
    if (current === null || current.path === path) return
    ensureQueue()
    queue = placeLast(queue, path)
    order = placeLast(order, path)
    publishUpcoming()
  },

  async revealSong(path) {
    if (await askMain(() => window.brita.showInFolder(path))) return
    showNotice('That file is no longer there.')
  },

  async copyPath(path) {
    if (await askMain(() => window.brita.copyPath(path))) return
    showNotice('The path could not be copied.')
  },

  async downloadAgain(path) {
    try {
      const refusal = await window.brita.redownload({ type: 'song', path })
      showNotice(refusal ?? 'Downloading it again. See the Downloads page; the old file stays until the new one is complete.')
    } catch (error) {
      console.error('Could not download the song again', error)
      showNotice('The song could not be downloaded again.')
    }
  },

  goTo(value) {
    const { page: from, sideFolded } = get()
    set({ view: 'all', page: 'library', query: value, sideFolded: foldedAfter(from, 'library', sideFolded) })
  },
}))

/** The answer of a call to the main process; a failed call counts as "no". */
async function askMain(call: () => Promise<boolean>): Promise<boolean> {
  try {
    return await call()
  } catch (error) {
    console.error('A song action failed', error)
    return false
  }
}

// ---------- settings ----------

async function restoreSettings(): Promise<void> {
  let settings: Settings = { volume: 1, muted: false, shuffle: false, repeat: 'off', lastSong: null, outputDevice: '', ...DEFAULT_PREFERENCES }
  try {
    settings = await window.brita.loadSettings()
  } catch (error) {
    console.error('Loading the settings failed', error)
  }
  audio.volume = settings.volume
  audio.muted = settings.muted
  const { equalLoudness } = settings
  restorePath = settings.lastSong
  const { startPlaying, restartAfter, shuffleAtStart: shuffleChoice, repeatAtStart: repeatChoice, closeToTray, adBlock, downloadsAtOnce, downloadMessage, homePage, autoCollect, autoUpdate, theme } = settings
  useMusic.setState({
    volume: settings.volume,
    muted: settings.muted,
    shuffle: shuffleAtStart(shuffleChoice, settings.shuffle),
    repeat: repeatAtStart(repeatChoice, settings.repeat),
    outputId: settings.outputDevice,
    prefs: { startPlaying, restartAfter, shuffleAtStart: shuffleChoice, repeatAtStart: repeatChoice, closeToTray, adBlock, downloadsAtOnce, downloadMessage, homePage, autoCollect, autoUpdate, theme, equalLoudness },
  })
  settingsReady = true
}

function saveSoon(): void {
  if (!settingsReady) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flushSettings, 300)
}

function flushSettings(): void {
  if (!settingsReady) return
  clearTimeout(saveTimer)
  const { volume, muted, shuffle, repeat, current, prefs, outputId } = useMusic.getState()
  window.brita.saveSettings({ volume, muted, shuffle, repeat, lastSong: current?.path ?? restorePath, outputDevice: outputId, ...prefs })
}

window.addEventListener('pagehide', flushSettings)

// ---------- video folders ----------

async function restoreVideoFolders(): Promise<void> {
  try {
    useMusic.setState({ videoFolders: await window.brita.videoFolders() })
  } catch (error) {
    console.error('Loading the video folders failed', error)
  }
}

// ---------- favorites ----------

async function restoreFavorites(): Promise<void> {
  try {
    useMusic.setState({ favorites: await window.brita.loadFavorites() })
    favoritesReady = true
  } catch (error) {
    console.error('Loading the favorites failed', error)
  }
}

// ---------- play history ----------

async function restorePlays(): Promise<void> {
  try {
    useMusic.setState({ plays: await window.brita.loadHistory() })
    historyReady = true
  } catch (error) {
    console.error('Loading the play history failed', error)
  }
}

/** A new play of the song starts counting from zero (a new song, or the same song again). */
function startListening(): void {
  heard = 0
  counted = false
  lastTime = 0
}

/** Adds up the time really heard; once it is long enough the song counts as played, once. */
function listen(): void {
  const now = audio.currentTime
  if (!counted && !audio.paused) {
    heard += heardBetween(lastTime, now)
    const { current } = useMusic.getState()
    if (current !== null && heard >= secondsToCount(audio.duration)) countPlay(current.path)
  }
  lastTime = now
}

function countPlay(path: string): void {
  counted = true
  const plays = recordPlay(useMusic.getState().plays, path, Date.now())
  useMusic.setState({ plays })
  if (!historyReady) {
    console.error('The play history could not be loaded, so this play is not saved.')
    return
  }
  window.brita.saveHistory(plays)
}

// ---------- sound output ----------

/** The output the audio element really uses right now ('' is the system default). */
let sinkInUse = ''

/**
 * Sends the sound to an output. If Windows refuses (for example the device just vanished), the sound goes back
 * to the system default and the person is told why.
 */
async function switchOutput(id: string, failure: string): Promise<void> {
  try {
    await Promise.all(deck.all.map((element) => element.setSinkId(id)))
    sinkInUse = id
    useMusic.setState({ outputId: id })
  } catch (error) {
    console.error('Switching the sound output failed', error)
    await fallBackToDefault(failure)
  }
  saveSoon()
}

async function fallBackToDefault(message: string): Promise<void> {
  try {
    await Promise.all(deck.all.map((element) => element.setSinkId('')))
  } catch (error) {
    console.error('Going back to the default sound output failed', error)
  }
  sinkInUse = ''
  useMusic.setState({ outputId: '' })
  showNotice(message)
}

/** Looks at the connected outputs. A chosen output that is gone makes the sound return to the system default. */
async function refreshOutputs(): Promise<void> {
  let devices: MediaDeviceInfo[]
  try {
    devices = await navigator.mediaDevices.enumerateDevices()
  } catch (error) {
    console.error('Could not list the sound outputs', error)
    return
  }
  const outputs = listOutputs(devices)
  useMusic.setState({ outputs })
  const wanted = useMusic.getState().outputId
  const { id, lost } = pickOutput(wanted, outputs)
  if (lost) {
    await fallBackToDefault('The chosen sound output is no longer connected. Playing through the system default.')
    saveSoon()
  } else if (id !== sinkInUse) {
    await switchOutput(id, 'The chosen sound output could not be used. Playing through the system default.')
  }
}

/** Reads the outputs now and again whenever a device is plugged in or removed. */
function watchOutputs(): void {
  navigator.mediaDevices.addEventListener('devicechange', () => void refreshOutputs())
  void refreshOutputs()
}

// ---------- equal loudness ----------

/** How much the playing song is turned down (1: not at all). The volume the person set stays in the state. */
let songGain = 1
/** The factors already asked for, so a song that was looked at starts at its level right away. */
const gains = new Map<string, number>()

/** Gives the player element the person's volume, turned down for this song. `fade` is the sleep timer's share. */
function applyVolume(fade = 1): void {
  audio.volume = useMusic.getState().volume * songGain * fade
}

/** The factor of a song of the library, `ahead` for the one after the playing song. Videos of video folders are left as they are. */
async function askGain(path: string, ahead = false): Promise<number> {
  if (!useMusic.getState().prefs.equalLoudness || extraSongs.has(path)) return 1
  try {
    const gain = await window.brita.loudness(path, ahead)
    gains.set(path, gain)
    return gain
  } catch (error) {
    console.error('Could not get the loudness of a song', error)
    return 1
  }
}

/** Sets the level of the loaded song, and looks up the next one ahead of time. */
async function levelSong(): Promise<void> {
  const { current, prefs, upcoming } = useMusic.getState()
  songGain = prefs.equalLoudness && current !== null ? gains.get(current.path) ?? 1 : 1
  // A running fade sets the volume itself, step by step.
  if (!fading) applyVolume()
  if (current === null || !prefs.equalLoudness) return
  const asked = askGain(current.path)
  const next = upcoming[0]
  if (next !== undefined && next.path !== current.path) void askGain(next.path, true)
  const gain = await asked
  if (useMusic.getState().current?.path !== current.path) return // another song was loaded meanwhile
  songGain = useMusic.getState().prefs.equalLoudness ? gain : 1
  if (!fading) applyVolume()
}

// ---------- sleep timer ----------

const SLEEP_TICK_MS = 250
const FADE_STEP_MS = 50
const SLEEP_STOPPED = 'Sleep timer: playback stopped.'
let sleepTick: ReturnType<typeof setInterval> | undefined
let fadeTimer: ReturnType<typeof setInterval> | undefined
/** True while the sound fades out, so only then the volume is put back. */
let fading = false

/** Switches the timer off without touching the music. */
function clearSleep(): void {
  clearInterval(sleepTick)
  sleepTick = undefined
  useMusic.setState({ sleep: SLEEP_OFF, sleepLeft: 0 })
}

/** Counts down a timed sleep; when the time is up and music plays, the sound fades out and stops. */
function tickSleep(): void {
  const { sleep, sleepLeft } = useMusic.getState()
  if (sleep.kind !== 'time') {
    clearSleep()
    return
  }
  const left = secondsLeft(sleep.endsAt, Date.now())
  if (left > 0) {
    if (left !== sleepLeft) useMusic.setState({ sleepLeft: left })
    return
  }
  clearSleep()
  if (!audio.paused) startFade()
}

function startFade(): void {
  cancelFade()
  fading = true
  const began = performance.now()
  fadeTimer = setInterval(() => {
    const factor = fadeFactor(performance.now() - began, FADE_SECONDS)
    applyVolume(factor)
    if (factor > 0) return
    clearInterval(fadeTimer)
    fadeTimer = undefined
    audio.pause() // the "pause" event puts the volume back
    showNotice(SLEEP_STOPPED)
  }, FADE_STEP_MS)
}

/** Ends a fade and puts the volume back to what the person set. Does nothing when no fade runs. */
function cancelFade(): void {
  clearInterval(fadeTimer)
  fadeTimer = undefined
  if (!fading) return
  fading = false
  applyVolume()
}

/** The song just ended and the sleep timer is due, so nothing new starts. The next song waits, ready for the next press of Play. */
function stopAfterSong(message: string): void {
  clearSleep()
  if (useMusic.getState().repeat !== 'one') {
    const song = step(1)
    if (song !== null) load(song, false, false)
  }
  showNotice(message)
}

// ---------- queue and playback ----------

function setQueue(paths: string[], first: string | null): void {
  queue = paths
  order = useMusic.getState().shuffle ? shuffled(paths, first) : paths
}

/** After a restart the queue is empty: continue with the playlist of the loaded song. */
function ensureQueue(): void {
  const { current, library } = useMusic.getState()
  if (order.length > 0 || current === null || extraSongs.has(current.path)) return
  const songs = current.playlist === null ? library.songs : library.songs.filter((song) => song.playlist === current.playlist)
  setQueue(songs.map((song) => song.path), current.path)
}

/** Tells the screen which songs play next. */
function publishUpcoming(): void {
  ensureQueue()
  const { current, library } = useMusic.getState()
  const paths = upcoming(order, current?.path ?? null)
  const byPath = songsByPath(library)
  const songs: Song[] = []
  for (const path of paths) {
    const song = byPath.get(path)
    if (song === undefined) continue // gone from the library: it is passed over
    songs.push(song)
    if (songs.length === QUEUE_SHOWN) break
  }
  useMusic.setState({ upcoming: songs, upcomingCount: paths.length })
}

/** Every song the player can go to: the library's, and the videos of video folders it was given. */
function songsByPath(library: Library): Map<string, Song> {
  const byPath = new Map(library.songs.map((song) => [song.path, song]))
  for (const [path, song] of extraSongs) if (!byPath.has(path)) byPath.set(path, song)
  return byPath
}

/** The song after (1) or before (-1) the current one, or null at the end of the list. */
function step(direction: 1 | -1): Song | null {
  ensureQueue()
  const { current, repeat, library } = useMusic.getState()
  const byPath = songsByPath(library)
  let from = current?.path ?? null
  for (let tries = 0; tries < order.length; tries++) {
    const path = neighbour(order, from, direction, repeat)
    if (path === null) return null
    const song = byPath.get(path)
    if (song !== undefined) return song
    from = path // the file is gone from the library: pass over it
  }
  return null
}

function load(song: Song, play: boolean, byPlayer: boolean): void {
  automatic = byPlayer
  restorePath = null
  if (!byPlayer) {
    skips = 0
    showNotice(null)
  }
  const url = window.brita.songUrl(song.path)
  // A song made ready beforehand starts at once; it is put in use before its level is set.
  const ready = play && deck.takeOver(url)
  if (!ready) deck.drop()
  audio = deck.current()
  const duration = ready && Number.isFinite(audio.duration) ? audio.duration : 0
  useMusic.setState({ current: song, time: 0, duration, playError: null })
  startListening()
  publishUpcoming()
  void levelSong()
  if (!ready) audio.src = url
  if (play) startPlayback()
  saveSoon()
}

/** Near the end of a song the one that follows is loaded, so it can start without a pause. */
function readyNext(): void {
  const { current, repeat, sleep } = useMusic.getState()
  if (current === null || repeat === 'one' || sleep.kind === 'song') return
  if (!(audio.duration - audio.currentTime <= READY_AHEAD)) return
  const path = neighbour(order, current.path, 1, repeat)
  if (path === null) return
  const url = window.brita.songUrl(path)
  if (deck.holds(url)) return
  deck.prepare(url)
  void askGain(path, true)
}

function startPlayback(): void {
  cancelFade()
  audio.play().catch((error: unknown) => {
    // A newer song interrupting this one is normal; a real failure also fires the "error" event.
    if (error instanceof DOMException && error.name === 'AbortError') return
    console.error('Playback failed', error)
  })
}

function showNotice(text: string | null): void {
  clearTimeout(noticeTimer)
  useMusic.setState({ notice: text })
  if (text !== null) noticeTimer = setTimeout(() => useMusic.setState({ notice: null }), NOTICE_SECONDS * 1000)
}

function stopPlayback(): void {
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  deck.drop()
  queue = []
  order = []
  useMusic.setState({ current: null, playing: false, time: 0, duration: 0, playError: null, upcoming: [], upcomingCount: 0 })
  saveSoon()
}

/** Things that depend on the library: a vanished view or song, and the song of the last session. */
function afterLibrary(library: Library): void {
  if (openNext !== null) {
    const wanted = openNext
    if (library.playlists.some((playlist) => playlist.key === wanted.key)) {
      openNext = null
      useMusic.setState({ view: wanted.key, query: '' })
    } else if (Date.now() > wanted.until) {
      openNext = null
    }
  }
  const { view, current, videoFolders } = useMusic.getState()
  if (view !== 'all' && !isAutomaticView(view) && !library.playlists.some((playlist) => playlist.key === view)) useMusic.setState({ view: 'all', query: '' })
  if (current !== null && !isInsideAny(current.path, [...library.folders, ...videoFolders])) stopPlayback()
  if (restorePath !== null && useMusic.getState().current === null) {
    const song = library.songs.find((item) => item.path === restorePath)
    if (song !== undefined) load(song, useMusic.getState().prefs.startPlaying, false)
  }
}

function isAutomaticView(view: View): boolean {
  return view === FAVORITES_VIEW || view === RECENT_VIEW || view === MOST_VIEW
}

function handleMediaKey(key: MediaKey): void {
  const state = useMusic.getState()
  if (key === 'play-pause') state.togglePlay()
  else if (key === 'next') state.next()
  else if (key === 'previous') state.previous()
  else pauseAll()
}

/** True while the player bar, the media keys and the taskbar buttons control the video. */
function onVideo(): boolean {
  const { source, video } = useMusic.getState()
  return source === 'video' && video !== null
}

function pauseAll(): void {
  audio.pause()
  if (onVideo()) window.brita.controlVideo({ type: 'pause' })
}

/** The browser reports its video. A video that starts playing takes over from the music; one that is gone gives the bar back. */
function handleVideo(video: VideoState | null): void {
  const before = useMusic.getState().video
  if (video === null) {
    useMusic.setState({ video: null, source: 'music' })
    return
  }
  const started = video.playing && before?.playing !== true
  if (started) {
    audio.pause()
    useMusic.setState({ video, source: 'video' })
    return
  }
  useMusic.setState({ video })
}

deck.on('play', () => {
  // A song that starts pauses the video, and the controls go back to the music.
  if (useMusic.getState().video?.playing === true) window.brita.controlVideo({ type: 'pause' })
  useMusic.setState({ playing: true, source: 'music' })
})
deck.on('playing', () => { skips = 0 })
deck.on('pause', () => {
  // A song that ends also reports a pause first; a fade that still runs then is finished by "ended".
  if (!audio.ended) cancelFade()
  useMusic.setState({ playing: false })
})
deck.on('timeupdate', () => {
  listen()
  useMusic.setState({ time: audio.currentTime })
  readyNext()
})
deck.on('durationchange', () => {
  if (Number.isFinite(audio.duration)) useMusic.setState({ duration: audio.duration })
})

deck.on('ended', () => {
  useMusic.setState({ playing: false })
  if (useMusic.getState().sleep.kind === 'song') {
    stopAfterSong('Sleep timer: playback stopped after the song.')
    return
  }
  // The timer ran out in the last seconds: the song was over before the fade.
  if (fading) {
    cancelFade()
    stopAfterSong(SLEEP_STOPPED)
    return
  }
  if (useMusic.getState().repeat === 'one') {
    startListening()
    audio.currentTime = 0
    startPlayback()
    return
  }
  const song = step(1)
  if (song !== null) load(song, true, true)
})

deck.on('error', () => {
  const { current } = useMusic.getState()
  // A song the player came to by itself is passed over; one the person picked shows its message.
  if (automatic && current !== null && skips < Math.max(order.length, 1)) {
    const song = step(1)
    if (song !== null && song.path !== current.path) {
      skips++
      showNotice(`Skipped "${current.title}": it cannot be played.`)
      load(song, true, true)
      return
    }
  }
  useMusic.setState({ playing: false, playError: playErrorText(current) })
})

/** Plain words for a file the player cannot play. */
function playErrorText(current: Song | null): string {
  const type = current === null ? 'this' : current.ext.toUpperCase()
  if (current !== null && isVideoExt(current.ext)) return `This video cannot be played. Its ${type} file may hold a picture or sound format the player does not know, or it is damaged.`
  return `This song cannot be played. ${type} files may not be supported, or the file is damaged.`
}

// ---------- Windows media controls (volume flyout, lock screen) ----------

/** True while the active player (music or video) plays. */
function activePlaying(): boolean {
  const state = useMusic.getState()
  return onVideo() && state.video !== null ? state.video.playing : state.playing
}

/** Tells Windows what plays, and lets its buttons and the keyboard media keys control the player. */
function connectMediaSession(): void {
  const session = navigator.mediaSession
  const handlers: Array<[MediaSessionAction, () => void]> = [
    ['play', () => { if (!activePlaying()) useMusic.getState().togglePlay() }],
    ['pause', pauseAll],
    ['stop', pauseAll],
    ['nexttrack', () => useMusic.getState().next()],
    ['previoustrack', () => useMusic.getState().previous()],
  ]
  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler)
    } catch (error) {
      console.error(`The media session action ${action} is not supported`, error)
    }
  }
  useMusic.subscribe((state, before) => {
    if (state.current !== before.current) {
      const song = state.current
      session.metadata = song === null ? null : new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
        artwork: [{ src: window.brita.coverUrl(song.path), sizes: '512x512' }],
      })
    }
    if (state.playing !== before.playing || state.current !== before.current) {
      session.playbackState = state.current === null ? 'none' : state.playing ? 'playing' : 'paused'
    }
  })
}

connectMediaSession()

// The switch in the settings (or "Restore defaults") takes effect on the playing song at once. The settings are saved
// first, so the main process knows the switch before it is asked for a level.
useMusic.subscribe((state, before) => {
  if (state.prefs.equalLoudness === before.prefs.equalLoudness) return
  flushSettings()
  void levelSong()
})

// ---------- Tray menu ----------

/** The tray menu, the taskbar buttons and the mini player (main process) show the active player, so they are told whenever it changes. */
function reportActive(state: MusicState): void {
  if (state.source === 'video' && state.video !== null) {
    window.brita.reportPlayback({ playing: state.video.playing, song: { title: state.video.title, artist: 'Video', path: '' } })
    return
  }
  const song = state.current
  window.brita.reportPlayback({ playing: state.playing, song: song === null ? null : { title: song.title, artist: song.artist, path: song.path } })
}

useMusic.subscribe((state, before) => {
  const sameSong = state.playing === before.playing && state.current === before.current
  const sameVideo = state.source === before.source && state.video?.playing === before.video?.playing && state.video?.title === before.video?.title
  if (sameSong && sameVideo) return
  reportActive(state)
})

export function songsInView(library: Library, view: View, favorites: readonly string[], plays: readonly Play[]): Song[] {
  if (view === 'all') return library.songs
  if (view === FAVORITES_VIEW) return onlyFavorites(library.songs, favorites)
  if (view === RECENT_VIEW) return recentSongs(library.songs, plays)
  if (view === MOST_VIEW) return mostPlayedSongs(library.songs, plays)
  return library.songs.filter((song) => song.playlist === view)
}

/** What the list on screen shows: the songs of the view that match the search, in the chosen sort order. */
export function visibleSongs(library: Library, view: View, favorites: readonly string[], plays: readonly Play[], query: string, sort: Sort): Song[] {
  return sortSongs(filterSongs(songsInView(library, view, favorites, plays), query), sort)
}
