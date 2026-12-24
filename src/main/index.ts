import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, net, Notification, protocol, screen, session, shell, type WebContents } from 'electron'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import type { Blocker } from './ublock.ts'
import { startUblock } from './ublockSetup.ts'
import ublockShim from './ublockShim.js?raw'
import { createInterface } from 'node:readline'
import { createWriteStream, existsSync, rmSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { HOME_URL, sanitizeBounds, sanitizeFindAction, sanitizeTabAction } from './browserModel.ts'
import { createAppKeys } from './appKeys.ts'
import { BROWSER_PARTITION, createBrowserPane, type BrowserPane } from './browserPane.ts'
import { openSavedPages } from './savedPages.ts'
import { startFileDownload } from './fileDownload.ts'
import { createMediaList, type MediaEntry } from './mediaList.ts'
import { createPageCard, type ShownPage } from './mediaPage.ts'
import { createMediaMenu, type MediaMenu } from './mediaMenu.ts'
import { sanitizeMediaAction, sanitizePlaylistAction } from './mediaActions.ts'
import { isAllowedAddress } from '../shared/address.ts'
import { sanitizeBookmarkAction } from './savedPagesModel.ts'
import { sanitizeVideoCommand } from './videoModel.ts'
import { createDownloader } from './downloader.ts'
import { createFfmpeg, extractWithTar } from './ffmpeg.ts'
import { createSongDownload, type SongDownload } from './songDownload.ts'
import { createVideoRemote, type VideoRemote } from './videoRemote.ts'
import { serveCover, type StillMaker } from './covers.ts'
import { createStills } from './stills.ts'
import { createLoudness, type Loudness } from './loudness.ts'
import { readTrackGain } from './tags.ts'
import { listVideoFolder } from './videoFolders.ts'
import { describeSongs, type KnownMap } from './describe.ts'
import { handleDrop } from './drop.ts'
import { MEDIA_SCHEME, serveSong } from './media.ts'
import { isMiniKey } from './miniModel.ts'
import { createMiniPlayer } from './miniPlayer.ts'
import { loadCache, loadCollector, loadFavorites, loadFolders, loadHistory, loadLoudness, loadSettings, loadSources, sanitizeFavorites, sanitizePlays, saveCache, saveCollector, saveFavorites, saveFolders, saveHistory, saveLoudness, saveSettings, saveSources, sanitizeSettings, type Stamp } from './persist.ts'
import { createCollector, type Collector } from './collector.ts'
import { safeFileName } from './mediaModel.ts'
import { DEFAULT_FORMAT, isFormat, kindOf } from '../shared/formats.ts'
import { COLLECTOR_MESSAGES, linksIn, placeIn, sanitizeCollectorAction } from './collectorModel.ts'
import { createAutoCollect } from './autoCollect.ts'
import { createShownPlaylist, type ShownPlaylist } from './shownPlaylist.ts'
import type { RunHelper } from './playlistReader.ts'
import { createSources } from './sources.ts'
import { replaceFile } from './replaceFile.ts'
import { askedPlace, BRITA_VIDEOS, DOWNLOADS_FOLDER, nameFromPageTitle, type OwnRoots, queueDoneText, type QueueResult, SONG_MESSAGES, videoLink } from './songDownloadModel.ts'
import { createPlaylist } from './playlist.ts'
import { buildLibrary, scanFolder, withoutVideoFolders } from './scan.ts'
import { findSong, isSongPath } from './songActions.ts'
import { createThumbar, type ThumbarController } from './thumbar.ts'
import { createTrayController } from './tray.ts'
import { sanitizeReport } from './trayMenu.ts'
import { startUpdates } from './updateSetup.ts'
import { createStartScreen } from './updateWindow.ts'
import { createStartUpdate, type StartUpdate } from './updates.ts'
import { createWatcher } from './watch.ts'
import { DEFAULT_SIZE, loadWindowState, MIN_HEIGHT, MIN_WIDTH, saveWindowState, type WindowState } from './windowState.ts'
import type { CreateResult, DownloadFormat, DropResult, Library, MediaKey, Progress, ThemeName } from '../shared/types.ts'
import trayIcon from '../../build/icon.ico?asset'
import { dataFolder } from './dataFolder.ts'

const SAVE_EVERY_MS = 15000

// Kira Music keeps the data folder of Brita Music, so favorites, history and settings stay (before anything reads it).
app.setPath('userData', dataFolder(app.getPath('userData'), app.getName(), app.getPath('appData')))

// With the window hidden in the tray, starting the program again must open that window, not a second copy.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  console.error('Kira Music is already running.')
  app.quit()
}

let mainWindow: BrowserWindow | null = null
/** The view of the Browser page. It belongs to the main window. */
let browser: BrowserPane | null = null
/** Reads and controls the video that plays in the browser view. */
let video: VideoRemote | null = null
let thumbar: ThumbarController | null = null
/** Saves songs of videos the browser shows, several at once. */
let songs: SongDownload | null = null
/** Blocks ads and trackers in the browser view (uBlock Origin). */
let adblock: Blocker | null = null
/** The start page chosen in the settings; '' means YouTube. */
let homePage = ''
/** "Install updates automatically": the start screen installs a newer version before the app opens. */
let autoUpdate = false
/** The theme chosen in the settings; the mini player and the download menu follow it. */
let theme: ThemeName = 'classic'
/** The floating download menu over the Browser page. */
let mediaMenu: MediaMenu | null = null
/** Links that wait until the person starts them. */
let collector: Collector | null = null
/** The playlist the shown page belongs to. */
let shownPlaylist: ShownPlaylist | null = null
/** "Auto collect": every video the Browser opens goes into the collector while it is on. */
const autoCollect = createAutoCollect((link) => collector?.add([link]) ?? null, tellPerson)

/** Shows a short message in the player bar; without one nothing happens. */
function tellPerson(message: string | null | undefined): void {
  if (!message || mainWindow === null || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('app:notice', message)
}

/** The address the Browser shows (the app check may name it in a development run). */
function shownAddress(): string {
  return (app.isPackaged ? undefined : process.env['BRITA_TEST_VIDEO_URL']) || browser?.state().url || ''
}

/** The page the Browser shows: its tab, address and title; null before it shows one. */
function shownPage(): ShownPage | null {
  const url = shownAddress()
  const state = browser?.state()
  if (url === '' || state === undefined) return null
  const title = state.tabs.find((tab) => tab.id === state.activeTab)?.title ?? ''
  return { tabId: state.activeTab, url, title }
}

/** Fetches a web picture (JPEG, PNG or WebP) as a data address, or null. The app check never goes to the web for pictures. */
async function fetchPicture(address: string): Promise<string | null> {
  if (!app.isPackaged && process.env['BRITA_TEST_DOWNLOADER_SCRIPT'] !== undefined) return null
  const response = await net.fetch(address)
  const type = response.headers.get('content-type') ?? ''
  if (!response.ok || !/^image\/(?:jpeg|png|webp)$/.test(type)) return null
  return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`
}

/** Stops a downloader and what it started (its program starts a second process), so no download outlives the app or a cancel. */
function stopProcessTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
}
/** True while the screen shows the Browser page: only then its keys work. */
let browserPageOpen = false

/** Set once the program is really leaving, so closing the window no longer hides it in the tray. */
let quitting = false

/** Brings the window back from the tray or from behind other windows. */
function showWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function sendMediaKey(key: MediaKey): void {
  if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send('media:key', key)
}

const mini = createMiniPlayer({
  preload: path.join(__dirname, '../preload/index.js'),
  positionFile: () => path.join(app.getPath('userData'), 'mini.json'),
  load(window) {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl) void window.loadURL(`${devUrl}/mini.html`)
    else void window.loadFile(path.join(__dirname, '../renderer/mini.html'))
  },
  anchor: () => mainWindow,
})

/** "Tell me when downloads are done", from the settings. */
let downloadMessage = true
/** The last message, kept so it can still be clicked later (an unused one would be thrown away). */
let doneNotice: Notification | null = null

function tellDownloadsDone(result: QueueResult): void {
  if (!downloadMessage || !Notification.isSupported()) return
  doneNotice = new Notification({ title: 'Downloads finished', body: queueDoneText(result) })
  doneNotice.on('click', () => {
    showWindow()
    if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send('downloads:open')
  })
  doneNotice.show()
}

const tray = createTrayController(trayIcon, {
  open: showWindow,
  mini: () => mini.open(),
  playPause: () => sendMediaKey('play-pause'),
  next: () => sendMediaKey('next'),
  quit: () => app.quit(),
})

let folders: string[] = []
/** The folders of the Videos page. Their files are never songs. */
let videoFolders: string[] = []
/** Makes a picture of a video that has none (needs ffmpeg); set once ffmpeg is looked for. */
let stillMaker: StillMaker | undefined
/** "Equal loudness": knows how loud each song is; set once ffmpeg is looked for. */
let loudness: Loudness | undefined
let remembered: Library | null = null
let known: KnownMap = new Map()
let refreshCount = 0
/** The window that shows the library; the folder watcher reports to it. */
let shownIn: WebContents | null = null
/** The library as the window last got it, so a change-free look at the folders does not redraw the list. */
let lastSent = ''

const watcher = createWatcher(() => {
  if (shownIn !== null && !shownIn.isDestroyed()) void refresh(shownIn, true)
})

/** Tells the Videos page that something in a video folder changed, so it reads its folder again. */
const videoWatcher = createWatcher(() => {
  if (shownIn !== null && !shownIn.isDestroyed()) shownIn.send('videos:changed')
})

protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
])

const foldersFile = () => path.join(app.getPath('userData'), 'folders.json')
const videoFoldersFile = () => path.join(app.getPath('userData'), 'video-folders.json')
const cacheFile = () => path.join(app.getPath('userData'), 'library-cache.json')
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
const windowFile = () => path.join(app.getPath('userData'), 'window.json')
const favoritesFile = () => path.join(app.getPath('userData'), 'favorites.json')
const historyFile = () => path.join(app.getPath('userData'), 'history.json')
const browserFile = () => path.join(app.getPath('userData'), 'browser.json')
const visitsFile = () => path.join(app.getPath('userData'), 'visits.json')
const collectorFile = () => path.join(app.getPath('userData'), 'collector.json')
const sourcesFile = () => path.join(app.getPath('userData'), 'sources.json')
const loudnessFile = () => path.join(app.getPath('userData'), 'loudness.json')

function sameFolders(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((folder, index) => folder.toLowerCase() === b[index].toLowerCase())
}

/** Reads what the last session left behind. Anything unreadable just means the library is built again. */
async function restoreState(): Promise<void> {
  try {
    folders = await loadFolders(foldersFile())
    videoFolders = await loadFolders(videoFoldersFile())
    const cache = await loadCache(cacheFile())
    if (cache === null) return
    remembered = cache.library
    for (const song of cache.library.songs) {
      const stamp = cache.stamps[song.path.toLowerCase()]
      if (stamp !== undefined) {
        known.set(song.path.toLowerCase(), {
          details: { title: song.title, artist: song.artist, album: song.album, duration: song.duration },
          stamp,
        })
      }
    }
  } catch (error) {
    console.error('Could not read the remembered library', error)
  }
}

function rememberedLibrary(): Library {
  if (remembered !== null && sameFolders(remembered.folders, folders)) return remembered
  return { folders, playlists: [], songs: [], unreadable: [], missing: [] }
}

function stampsOf(map: KnownMap): Record<string, Stamp> {
  return Object.fromEntries([...map].map(([id, entry]) => [id, entry.stamp]))
}

function remember(library: Library, map: KnownMap): void {
  remembered = library
  loudness?.wake()
  saveCache(cacheFile(), library, stampsOf(map)).catch((error: unknown) => {
    console.error('Could not save the library for the next start', error)
  })
}

/**
 * Scans the music folders, then reads song details in the background and reports to the window.
 * A `quiet` look (started by the folder watcher) tells the window only if something is different.
 */
async function refresh(sender: WebContents, quiet = false): Promise<void> {
  const id = ++refreshCount
  const cancelled = () => id !== refreshCount || sender.isDestroyed()
  const send = (channel: string, value: Library | Progress | null) => {
    if (sender.isDestroyed()) return
    if (channel === 'library:updated') {
      const signature = JSON.stringify(value)
      if (quiet && signature === lastSent) return
      lastSent = signature
    }
    sender.send(channel, value)
  }

  try {
    const scans = await Promise.all(folders.map(scanFolder))
    const base = buildLibrary(scans.map((scan) => withoutVideoFolders(scan, videoFolders)))
    let lastSave = Date.now()
    const result = await describeSongs(base.songs, known, {
      isCancelled: cancelled,
      onSnapshot(songs, progress, readSoFar) {
        if (cancelled()) return
        const library = { ...base, songs }
        send('library:updated', library)
        send('library:progress', progress)
        if (progress !== null && Date.now() - lastSave >= SAVE_EVERY_MS) {
          lastSave = Date.now()
          remember(library, readSoFar)
        }
      },
    })
    if (cancelled()) {
      for (const [key, entry] of result.known) known.set(key, entry)
      return
    }

    known = result.known
    const library = { ...base, songs: result.songs }
    if (result.read > 0) send('library:updated', library)
    send('library:progress', null)
    remember(library, known)
  } catch (error) {
    console.error('Reading the music folders failed', error)
    send('library:progress', null)
  }
}

async function addFolder(window: BrowserWindow): Promise<boolean> {
  const result = await dialog.showOpenDialog(window, {
    title: 'Choose your music folder',
    properties: ['openDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return false

  await adoptFolder(await realpath(result.filePaths[0]))
  void refresh(window.webContents)
  return true
}

/** Remembers a music folder (given as its real path) unless it is known already. */
async function adoptFolder(folder: string): Promise<void> {
  if (folders.some((item) => item.toLowerCase() === folder.toLowerCase())) return
  const next = [...folders, folder]
  await saveFolders(foldersFile(), next)
  folders = next
  watcher.sync(folders)
}

/** Asks for a video folder and remembers it. The new list, or null if nothing new was chosen. */
async function addVideoFolder(window: BrowserWindow): Promise<string[] | null> {
  const result = await dialog.showOpenDialog(window, { title: 'Choose a video folder', properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) return null
  const folder = await realpath(result.filePaths[0])
  if (videoFolders.some((item) => item.toLowerCase() === folder.toLowerCase())) return videoFolders
  await storeVideoFolders([...videoFolders, folder], window.webContents)
  return videoFolders
}

/** Saves the video folders, watches them, and reads the music folders again (their videos may now be hidden or shown). */
async function storeVideoFolders(next: string[], sender: WebContents): Promise<void> {
  await saveFolders(videoFoldersFile(), next)
  videoFolders = next
  videoWatcher.sync(videoFolders)
  void refresh(sender)
}

/** Something was dropped on the window: folders become music folders, songs dropped on a playlist are copied into it. */
async function dropped(paths: unknown, playlist: unknown, sender: WebContents): Promise<DropResult> {
  const result = await handleDrop(folders, paths, playlist, adoptFolder)
  if (result.added > 0 || result.copied > 0) void refresh(sender)
  return result
}

/** Makes the app forget a music folder. Nothing on disk is touched. */
async function removeFolder(folder: string, sender: WebContents): Promise<void> {
  const next = folders.filter((item) => item.toLowerCase() !== folder.toLowerCase())
  if (next.length === folders.length) return
  await saveFolders(foldersFile(), next)
  folders = next
  watcher.sync(folders)
  void refresh(sender)
}

/** Makes a new folder in a music folder. The watcher would notice it too; this shows it at once. */
async function newPlaylist(folder: unknown, name: unknown, sender: WebContents): Promise<CreateResult> {
  const result = await createPlaylist(folders, folder, name)
  if (result.ok) void refresh(sender)
  return result
}

let settingsWrite: Promise<void> = Promise.resolve()

/** The tray icon follows the setting. Without the icon the window cannot be hidden, so it comes back. */
function applyTraySetting(keepInTray: boolean): void {
  tray.setEnabled(keepInTray)
  if (!tray.isActive() && mainWindow !== null && !mainWindow.isDestroyed() && !mainWindow.isVisible()) showWindow()
}

/** Keeps the theme and hands a change to the app's other pages (the main window changed it itself). */
function setTheme(next: ThemeName): void {
  if (next === theme) return
  theme = next
  mini.send('theme', next)
  mediaMenu?.contents()?.send('theme', next)
}

function storeSettings(data: unknown): void {
  const settings = sanitizeSettings(data)
  applyTraySetting(settings.closeToTray)
  void adblock?.setEnabled(settings.adBlock)
  songs?.setLimit(settings.downloadsAtOnce)
  downloadMessage = settings.downloadMessage
  homePage = settings.homePage
  autoUpdate = settings.autoUpdate
  setTheme(settings.theme)
  loudness?.setEnabled(settings.equalLoudness)
  autoCollect.setEnabled(settings.autoCollect, shownAddress())
  settingsWrite = settingsWrite
    .then(() => saveSettings(settingsFile(), settings))
    .catch((error: unknown) => console.error('Could not save the settings', error))
}

let favoritesWrite: Promise<void> = Promise.resolve()

function storeFavorites(data: unknown): void {
  const songs = sanitizeFavorites({ songs: data })
  favoritesWrite = favoritesWrite
    .then(() => saveFavorites(favoritesFile(), songs))
    .catch((error: unknown) => console.error('Could not save the favorites', error))
}

let historyWrite: Promise<void> = Promise.resolve()

function storeHistory(data: unknown): void {
  const plays = sanitizePlays({ plays: data })
  historyWrite = historyWrite
    .then(() => saveHistory(historyFile(), plays))
    .catch((error: unknown) => console.error('Could not save the play history', error))
}

const MEDIA_KEYS: Array<[accelerator: string, key: MediaKey]> = [
  ['MediaPlayPause', 'play-pause'],
  ['MediaNextTrack', 'next'],
  ['MediaPreviousTrack', 'previous'],
  ['MediaStop', 'stop'],
]

/**
 * Off: on Windows the media keys and the volume flyout are handled by the page's media session (see
 * `connectMediaSession` in the store). Registering the keys here as well would take them away from it.
 */
const USE_GLOBAL_MEDIA_KEYS = false

/** The keyboard's media keys control the player even while another program has the focus. */
function registerMediaKeys(window: BrowserWindow): void {
  for (const [accelerator, key] of MEDIA_KEYS) {
    const registered = globalShortcut.register(accelerator, () => {
      if (!window.isDestroyed()) window.webContents.send('media:key', key)
    })
    if (!registered) console.error(`The media key ${accelerator} is used by another program and does not work here.`)
  }
}

const SAVE_WINDOW_AFTER_MS = 400

/** Remembers the size, position and maximized state, so the next start opens the window in the same place. */
function rememberWindow(window: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const save = () => {
    clearTimeout(timer)
    // Full screen is only for the moment; the state before it is saved already.
    if (window.isDestroyed() || window.isFullScreen()) return
    const { x, y, width, height } = window.getNormalBounds()
    try {
      saveWindowState(windowFile(), { x, y, width, height, maximized: window.isMaximized() })
    } catch (error) {
      console.error('Could not save the window position', error)
    }
  }
  const saveSoon = () => {
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_WINDOW_AFTER_MS)
  }
  window.on('resize', saveSoon)
  window.on('move', saveSoon)
  window.on('maximize', saveSoon)
  window.on('unmaximize', saveSoon)
  window.on('close', save)
}

/** With the tray on, the close button hides the window and the music plays on. Quit in the tray menu really ends the program. */
function keepInTrayOnClose(window: BrowserWindow): void {
  window.on('close', (event) => {
    if (quitting || !tray.isActive()) return
    event.preventDefault()
    window.hide()
  })
  // Windows must be able to shut down: a window that refuses to close would hold it up.
  window.on('session-end', () => { quitting = true })
}

function createWindow(): BrowserWindow {
  const screens = screen.getAllDisplays().map((display) => display.workArea)
  let saved: WindowState | null = null
  try {
    saved = loadWindowState(windowFile(), screens)
  } catch (error) {
    console.error('Could not read the window position', error)
  }
  const window = new BrowserWindow({
    width: saved?.width ?? DEFAULT_SIZE.width,
    height: saved?.height ?? DEFAULT_SIZE.height,
    ...(saved?.x === undefined ? {} : { x: saved.x, y: saved.y }),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    backgroundColor: '#16171a',
    title: 'Kira Music',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (saved?.maximized) window.maximize()
  rememberWindow(window)
  keepInTrayOnClose(window)

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(path.join(__dirname, '../renderer/index.html'))
  return window
}

// Chromium inside Electron leaves the hardware media keys off; this switches them on for the page's media session.
// The keys only reach the app once a song has played (tested by Chris, 2026-11-05).
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService')

app.on('second-instance', showWindow)
app.on('before-quit', () => { quitting = true })

app.whenReady().then(async () => {
  if (!gotLock) return
  Menu.setApplicationMenu(null)
  // Windows shows a message under the name and icon of the Start menu shortcut with this id (the installer's appId).
  // A development run takes its own id: its message writes an "Electron" shortcut that would shadow the installed app.
  app.setAppUserModelId(app.isPackaged ? 'com.britakee.music' : 'com.britakee.music.dev')
  await restoreState()
  protocol.handle(MEDIA_SCHEME, (request) => {
    const isCover = new URL(request.url).host === 'cover'
    return isCover ? serveCover(request, () => folders, () => videoFolders, stillMaker) : serveSong(request, () => folders, () => videoFolders)
  })
  ipcMain.handle('library:load', (event) => {
    shownIn = event.sender
    lastSent = ''
    watcher.sync(folders)
    videoWatcher.sync(videoFolders)
    if (folders.length > 0) void refresh(event.sender)
    return rememberedLibrary()
  })
  ipcMain.handle('library:add-folder', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window === null) throw new Error('The app window is gone.')
    return addFolder(window)
  })
  ipcMain.handle('library:remove-folder', (event, folder: unknown) => {
    if (typeof folder !== 'string') throw new Error('A folder path is needed.')
    return removeFolder(folder, event.sender)
  })
  ipcMain.handle('videos:folders', () => videoFolders)
  ipcMain.handle('videos:add-folder', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window === null) throw new Error('The app window is gone.')
    return addVideoFolder(window)
  })
  ipcMain.handle('videos:remove-folder', async (event, folder: unknown) => {
    if (typeof folder !== 'string') throw new Error('A folder path is needed.')
    const next = videoFolders.filter((item) => item.toLowerCase() !== folder.toLowerCase())
    if (next.length !== videoFolders.length) await storeVideoFolders(next, event.sender)
    return videoFolders
  })
  ipcMain.handle('videos:list', (_event, folder: unknown) => {
    if (typeof folder !== 'string') throw new Error('A folder path is needed.')
    return listVideoFolder(path.resolve(folder), videoFolders)
  })
  ipcMain.handle('library:create-playlist', (event, folder: unknown, name: unknown) => newPlaylist(folder, name, event.sender))
  ipcMain.handle('drop:items', (event, paths: unknown, playlist: unknown) => dropped(paths, playlist, event.sender))
  ipcMain.handle('song:show-in-folder', async (_event, file: unknown) => {
    const found = await findSong(file, folders)
    if (found === null) return false
    shell.showItemInFolder(found)
    return true
  })
  ipcMain.handle('song:copy-path', async (_event, file: unknown) => {
    if (!isSongPath(file, folders)) return false
    try {
      await clipboard.writeText(file)
      return true
    } catch (error) {
      console.error('Could not copy the path', error)
      return false
    }
  })
  ipcMain.handle('settings:load', () => loadSettings(settingsFile()))
  ipcMain.on('settings:save', (_event, data: unknown) => storeSettings(data))
  ipcMain.on('player:state', (_event, data: unknown) => {
    const report = sanitizeReport(data)
    tray.report(report)
    thumbar?.report(report)
    mini.report(report)
  })
  ipcMain.on('mini:open', () => mini.open())
  ipcMain.on('mini:close', () => mini.close())
  ipcMain.on('mini:show-main', showWindow)
  ipcMain.handle('mini:state', () => mini.state())
  ipcMain.handle('theme:get', () => theme)
  ipcMain.on('mini:key', (_event, key: unknown) => {
    if (isMiniKey(key)) sendMediaKey(key)
  })
  ipcMain.handle('favorites:load', () => loadFavorites(favoritesFile()))
  ipcMain.on('favorites:save', (_event, data: unknown) => storeFavorites(data))
  ipcMain.handle('history:load', () => loadHistory(historyFile()))
  ipcMain.on('history:save', (_event, data: unknown) => storeHistory(data))
  ipcMain.handle('app:data-folder', () => app.getPath('userData'))
  const { updates, canLook, lookLater } = startUpdates((state) => {
    for (const open of BrowserWindow.getAllWindows()) open.webContents.send('update:state', state)
  })
  /** Set only while the start screen of an automatic update runs. */
  let startUpdate: StartUpdate | null = null
  const startScreen = createStartScreen({
    preload: path.join(__dirname, '../preload/index.js'),
    load(window) {
      const devUrl = process.env['ELECTRON_RENDERER_URL']
      if (devUrl) void window.loadURL(`${devUrl}/update.html`)
      else void window.loadFile(path.join(__dirname, '../renderer/update.html'))
    },
    onCross: () => startUpdate?.cross(),
  })
  const fromMainWindow = (sender: WebContents): boolean => mainWindow !== null && sender === mainWindow.webContents
  /** The main window or the floating download menu: both are the app's own pages. */
  const fromUi = (sender: WebContents): boolean => fromMainWindow(sender) || sender === mediaMenu?.contents()
  const toUi = (channel: string, value: unknown): void => {
    if (mainWindow === null || mainWindow.isDestroyed()) return
    mainWindow.webContents.send(channel, value)
    mediaMenu?.contents()?.send(channel, value)
  }
  const media = createMediaList(() => {
    toUi('media:list', media.groups())
    pageCard.refresh()
  })
  const pageCard = createPageCard({
    shown: shownPage,
    tabPicture: (tabId) => media.pictureOf(tabId),
    isProtected: (tabId, pageUrl) => media.isProtected(tabId, pageUrl),
    fetchPicture,
    report: (card) => mediaMenu?.contents()?.send('media:page', card),
  })
  /**
   * Where found videos and streams are saved: `Downloads` in the first video folder, as YouTube videos are (Chris,
   * 2026-12-19); without a video folder, `Videos\Brita Music` as since 0.4.
   */
  const videosFolder = () => (videoFolders[0] === undefined ? path.join(app.getPath('videos'), BRITA_VIDEOS) : path.join(videoFolders[0], DOWNLOADS_FOLDER))
  /** The folders a collector entry's own folder can go into (Step 6e). */
  const ownRoots = (): OwnRoots => ({ music: folders[0] ?? null, videos: videoFolders[0] ?? null, windowsVideos: app.getPath('videos') })
  /** Found files leave the list and wait in the link collector until they are started from there; what does not fit stays listed. */
  const collectMedia = (entries: MediaEntry[]): void => {
    if (collector === null) return
    const message = collector.addFiles(entries.map((entry) => ({
      url: entry.url,
      name: entry.name,
      picture: entry.thumbnail,
      file: {
        referer: `${new URL(isAllowedAddress(entry.pageUrl) ? entry.pageUrl : entry.url).origin}/`,
        ext: entry.ext,
        kind: entry.kind,
        size: entry.size,
        ...(entry.stream === undefined ? {} : { stream: entry.stream }),
      },
    })))
    const held = new Set(collector.list().map((entry) => entry.link))
    media.collect(entries.filter((entry) => held.has(entry.url)).map((entry) => entry.id))
    tellPerson(message)
  }
  /** The YouTube video the Browser shows goes into the link collector, named by its page until its title is read. */
  const collectShownVideo = (format?: DownloadFormat): void => {
    const page = shownPage()
    const link = videoLink(page?.url)
    if (page !== null && link !== null) tellPerson(collector?.add([link], nameFromPageTitle(page.title), format))
  }
  ipcMain.handle('media:list', (event) => (fromUi(event.sender) ? media.groups() : []))
  ipcMain.handle('media:page', (event) => (fromUi(event.sender) ? pageCard.card() : { title: '', picture: null }))
  ipcMain.on('media:action', (event, value: unknown) => {
    const action = sanitizeMediaAction(value)
    if (!fromUi(event.sender) || action === null) return
    if (!('id' in action)) {
      if (action.type === 'clear') media.clear()
      else if (action.type === 'collect-page') collectShownVideo(action.format)
      else collectMedia(media.all())
    } else if (action.type === 'collect') {
      const entry = media.get(action.id)
      if (entry !== undefined) collectMedia([entry])
    } else if (action.type === 'rename') media.rename(action.id, action.name)
    else {
      const address = media.get(action.id)?.url
      if (address !== undefined) clipboard.writeText(address).catch((error: unknown) => console.error('Could not copy the address', error))
    }
  })
  ipcMain.on('media-menu:toggle', (event, anchor: unknown) => {
    const { right, top } = (anchor ?? {}) as Record<string, unknown>
    if (fromMainWindow(event.sender) && Number.isFinite(right) && Number.isFinite(top)) mediaMenu?.toggle(Math.round(right as number), Math.round(top as number))
  })
  ipcMain.on('media-menu:close', (event) => {
    if (fromUi(event.sender)) mediaMenu?.close()
  })
  ipcMain.on('browser:place', (event, bounds: unknown) => {
    const clean = sanitizeBounds(bounds)
    if (fromMainWindow(event.sender) && clean !== null) browser?.place(clean)
  })
  ipcMain.on('browser:hide', (event) => {
    if (!fromMainWindow(event.sender)) return
    mediaMenu?.close()
    browser?.hide()
  })
  ipcMain.on('browser:page-open', (event, open: unknown) => {
    if (fromMainWindow(event.sender)) browserPageOpen = open === true
  })
  ipcMain.on('browser:move', (event, move: unknown) => {
    if (!fromMainWindow(event.sender)) return
    if (move === 'back') browser?.back()
    else if (move === 'forward') browser?.forward()
    else if (move === 'reload') browser?.reload()
    else if (move === 'zoom-reset') browser?.zoom('zoom-reset')
  })
  ipcMain.on('browser:find', (event, action: unknown) => {
    const clean = sanitizeFindAction(action)
    if (fromMainWindow(event.sender) && clean !== null) browser?.find(clean)
  })
  ipcMain.on('browser:tab', (event, action: unknown) => {
    const clean = sanitizeTabAction(action)
    if (fromMainWindow(event.sender) && clean !== null) browser?.tab(clean)
  })
  ipcMain.on('browser:bookmark', (event, action: unknown) => {
    const clean = sanitizeBookmarkAction(action)
    if (fromMainWindow(event.sender) && clean !== null) browser?.bookmark(clean)
  })
  ipcMain.handle('browser:go', (event, text: unknown) => fromMainWindow(event.sender) && browser !== null && browser.go(typeof text === 'string' ? text : ''))
  ipcMain.on('video:command', (event, command: unknown) => {
    const clean = sanitizeVideoCommand(command)
    if (fromMainWindow(event.sender) && clean !== null) video?.command(clean)
  })
  const downloader = createDownloader({
    folder: path.join(app.getPath('userData'), 'downloader'),
    // Only a development run (never the installed program) may take the helper from a test address.
    base: app.isPackaged ? undefined : process.env['BRITA_TEST_DOWNLOADER_URL'] || undefined,
    fetchBytes: async (url) => {
      const response = await net.fetch(url)
      if (!response.ok) throw new Error(`${url} answered ${response.status}`)
      return new Uint8Array(await response.arrayBuffer())
    },
    run: (exe, args) => new Promise((resolve, reject) => {
      execFile(exe, [...args], { timeout: 120000, windowsHide: true }, (error, stdout) => (error === null ? resolve(stdout) : reject(error)))
    }),
    report: (state) => {
      toUi('downloader:state', state)
      if (state.kind !== 'ready') return
      collector?.helperReady()
      shownPlaylist?.helperReady()
    },
  })
  // The helper keeps itself up to date: once at every start, silently, like the app's own update check.
  void downloader.find().then(() => downloader.update())
  ipcMain.handle('downloader:state', () => downloader.state())
  ipcMain.handle('downloader:get', (event) => (fromUi(event.sender) ? downloader.download() : undefined))
  // ffmpeg joins picture and sound of a music video. It is fetched once on a click and never updated by the app.
  const ffmpeg = createFfmpeg({
    folder: path.join(app.getPath('userData'), 'ffmpeg'),
    base: app.isPackaged ? undefined : process.env['BRITA_TEST_FFMPEG_URL'] || undefined,
    fetchText: async (url) => {
      const response = await net.fetch(url)
      if (!response.ok) throw new Error(`${url} answered ${response.status}`)
      return response.text()
    },
    fetchToFile: async (url, file) => {
      const response = await net.fetch(url)
      if (!response.ok || response.body === null) throw new Error(`${url} answered ${response.status}`)
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(file))
    },
    extract: extractWithTar,
    run: (exe, args) => new Promise((resolve, reject) => {
      execFile(exe, [...args], { timeout: 60000, windowsHide: true }, (error, stdout) => (error === null ? resolve(stdout) : reject(error)))
    }),
    report: (state) => {
      toUi('ffmpeg:state', state)
      if (state.kind === 'ready') loudness?.wake()
    },
  })
  void ffmpeg.find()
  const loud = createLoudness({
    load: () => loadLoudness(loudnessFile()),
    save: (map) => saveLoudness(loudnessFile(), map),
    stamp: async (file) => {
      try {
        const info = await stat(file)
        return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : null
      } catch {
        return null // The file is gone; there is nothing to measure.
      }
    },
    tagGain: readTrackGain,
    ffmpeg: () => ffmpeg.exePath(),
    run: (exe, args) => new Promise((resolve, reject) => {
      execFile(exe, [...args], { timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, _stdout, stderr) => (error === null ? resolve(stderr) : reject(error)))
    }),
    songs: () => remembered?.songs.map((song) => song.path) ?? [],
  })
  loudness = loud
  ipcMain.handle('song:loudness', (event, file: unknown, ahead: unknown) => (fromMainWindow(event.sender) && isSongPath(file, folders) ? loud.gain(file, ahead === true) : 1))
  const stills = createStills({
    folder: path.join(app.getPath('userData'), 'stills'),
    ffmpeg: () => ffmpeg.exePath(),
    run: (exe, args) => new Promise((resolve, reject) => {
      execFile(exe, [...args], { timeout: 30000, windowsHide: true }, (error) => (error === null ? resolve() : reject(error)))
    }),
  })
  // The cover server only asks for files it allows (inside a music or video folder).
  stillMaker = (file) => stills.get(file)
  ipcMain.handle('ffmpeg:state', () => ffmpeg.state())
  ipcMain.handle('ffmpeg:get', (event) => (fromUi(event.sender) ? ffmpeg.download() : undefined))
  // Only the app check may put a script in front of the helper's arguments (so a stand-in can play the helper); the installed program never does.
  const testScript = app.isPackaged ? undefined : process.env['BRITA_TEST_DOWNLOADER_SCRIPT']
  const tempFolder = path.join(app.getPath('userData'), 'downloader', 'tmp')
  // Unfinished files of an earlier run cannot be continued, so they go before anything new starts.
  try {
    rmSync(tempFolder, { recursive: true, force: true })
  } catch (error) {
    console.error('Could not remove old unfinished downloads', error)
  }
  // Only the app check may name the page address itself (its test site is not on YouTube); the installed program never does.
  const currentUrl = shownAddress
  const pageTitle = (): string => {
    const state = browser?.state()
    return state?.tabs.find((tab) => tab.id === state.activeTab)?.title ?? ''
  }
  const sources = createSources(() => loadSources(sourcesFile()), (list) => saveSources(sourcesFile(), list))
  songs = createSongDownload({
    // The browser's own session, so a file behind a login of that site is handed out.
    startFile: (request, report) => startFileDownload((url, init) => session.fromPartition(BROWSER_PARTITION).fetch(url, { ...init, referrerPolicy: 'unsafe-url' }), request, report),
    helper: () => downloader.exePath(),
    ffmpeg: () => ffmpeg.exePath(),
    currentUrl,
    pageTitle,
    remember: (file, link, kind) => sources.remember(file, link, kind),
    sourceOf: (file) => sources.sourceOf(file),
    replaceFile,
    musicFolder: () => folders[0] ?? null,
    videoFolder: () => videoFolders[0] ?? null,
    tempFolder,
    start: (exe, args, onLine) => {
      const child = spawn(exe, testScript === undefined ? [...args] : [testScript, ...args], { windowsHide: true })
      const ended = new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
        let stderr = ''
        child.stderr.setEncoding('utf8')
        child.stderr.on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-20000) })
        createInterface({ input: child.stdout.setEncoding('utf8') }).on('line', onLine)
        child.once('error', reject)
        child.once('close', (code) => resolve({ code, stderr }))
      })
      return { ended, stop: () => stopProcessTree(child) }
    },
    report: (state) => toUi('song-download:state', state),
    reportList: (items) => toUi('downloads:list', items),
    saved: () => {
      if (mainWindow !== null && !mainWindow.isDestroyed()) void refresh(mainWindow.webContents)
    },
    queueDone: tellDownloadsDone,
  })
  ipcMain.handle('song-download:state', () => songs?.state() ?? { kind: 'idle', canSave: false })
  ipcMain.handle('song-download:start', (event, format: unknown) => (fromUi(event.sender) ? songs?.download(isFormat(format) ? format : DEFAULT_FORMAT) : undefined))
  ipcMain.handle('downloads:list', () => songs?.list() ?? [])
  ipcMain.on('downloads:cancel', (event, id: unknown) => {
    if (fromMainWindow(event.sender) && typeof id === 'number') songs?.cancel(id)
  })
  ipcMain.on('downloads:clear', (event) => {
    if (fromMainWindow(event.sender)) songs?.clearFinished()
  })
  ipcMain.handle('downloads:show', (event, id: unknown) => {
    const file = fromMainWindow(event.sender) && typeof id === 'number' ? songs?.fileOf(id) ?? null : null
    if (file === null || !existsSync(file)) return false
    shell.showItemInFolder(file)
    return true
  })
  ipcMain.handle('downloads:again', (event, target: unknown) => {
    if (!fromMainWindow(event.sender) || songs === null) return null
    const { type, id, path: file } = (target ?? {}) as Record<string, unknown>
    if (type === 'download' && typeof id === 'number') return songs.redownload({ id })
    // Only a file the app itself saved has a noted link, so no other file can be replaced.
    if (type === 'song' && typeof file === 'string' && sources.sourceOf(file) !== null) return existsSync(file) ? songs.redownload({ file }) : SONG_MESSAGES.folderGone
    return SONG_MESSAGES.notAgain
  })
  ipcMain.handle('song:can-again', (event, file: unknown) => fromMainWindow(event.sender) && typeof file === 'string' && sources.sourceOf(file) !== null && existsSync(file))
  /** Asks the downloader for titles and lists; nothing is saved. */
  const readWithHelper: RunHelper = (exe, args) => new Promise((resolve) => {
    execFile(exe, testScript === undefined ? [...args] : [testScript, ...args], { timeout: 60000, windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1
      resolve({ code, stdout, stderr })
    })
  })
  const playlistShown = createShownPlaylist({
    helper: () => downloader.exePath(),
    run: readWithHelper,
    report: (state) => toUi('shown-playlist:state', state),
  })
  shownPlaylist = playlistShown
  /** Every song of the shown playlist goes into the download queue, numbered in a folder of the playlist's name. */
  const downloadShownPlaylist = (format: DownloadFormat): string | null => {
    const shown = playlistShown.current()
    if (songs === null || shown === null) return SONG_MESSAGES.noStart
    const { link, info } = shown
    let refusal: string | null = null
    for (const song of info.songs) {
      refusal ??= songs.downloadLink(song.link, format, song.title || null, placeIn(link, info.title, song.position, info.total))
    }
    return refusal
  }
  ipcMain.handle('shown-playlist:state', () => playlistShown.state())
  ipcMain.handle('shown-playlist:action', (event, value: unknown) => {
    const action = sanitizePlaylistAction(value)
    if (!fromUi(event.sender) || action === null) return SONG_MESSAGES.noStart
    if (action.type === 'download') return downloadShownPlaylist(action.format)
    const shown = playlistShown.current()
    return shown === null || collector === null ? SONG_MESSAGES.noStart : collector.addPlaylist(shown.link, shown.info, action.format)
  })
  collector = createCollector({
    load: () => loadCollector(collectorFile()),
    save: (entries) => saveCollector(collectorFile(), entries),
    helper: () => downloader.exePath(),
    run: readWithHelper,
    picture: fetchPicture,
    report: (entries) => toUi('collector:list', entries),
    // null from the queue means "started", so it must not fall through to a message.
    start: (entry) => {
      if (songs === null) return SONG_MESSAGES.noStart
      const own = askedPlace(entry, kindOf(entry.format), ownRoots())
      if (own === 'missing') return SONG_MESSAGES.noMusicFolder
      const fileName = entry.named === true && entry.title !== null ? safeFileName(entry.title) || null : null
      return songs.downloadLink(entry.link, entry.format, entry.title, entry.list ?? null, own, fileName)
    },
    startFile: (entry) => {
      if (songs === null || entry.file === undefined) return SONG_MESSAGES.noStart
      const kind = entry.file.stream === undefined ? entry.file.kind : 'video'
      const own = askedPlace(entry, kind, ownRoots())
      if (own === 'missing') return SONG_MESSAGES.noMusicFolder
      // Videos go into Downloads of the first video folder (else the Windows Videos folder), sound into the playlist Downloads.
      const folder = own?.home ?? (kind === 'video' ? videosFolder() : null)
      if (entry.file.stream !== undefined) return songs.addStream({ url: entry.link, referer: entry.file.referer, name: entry.title ?? 'Video', folder: folder ?? videosFolder(), ...(own === null ? {} : { root: own.root }) })
      void songs.addFile({ url: entry.link, referer: entry.file.referer, name: entry.title ?? entry.file.kind, ext: entry.file.ext, folder })
      return null
    },
  })
  // The download menu reads it too, to mark files that wait there already.
  ipcMain.handle('collector:list', (event) => (fromUi(event.sender) ? collector?.list() ?? [] : []))
  ipcMain.handle('collector:action', async (event, value: unknown) => {
    const action = sanitizeCollectorAction(value)
    if (!fromMainWindow(event.sender) || action === null || collector === null) return null
    if (action.type === 'paste') {
      const links = linksIn(await clipboard.readText())
      return links.length === 0 ? COLLECTOR_MESSAGES.noLinks : collector.add(links)
    }
    if (action.type === 'remove') collector.remove(action.links)
    else if (action.type === 'format') collector.setFormat(action.links, action.format)
    else if (action.type === 'folder') collector.setFolder(action.links, action.name)
    else if (action.type === 'tidy') return collector.tidy(action.links)
    else if (action.type === 'rename') collector.rename(action.links[0] ?? '', action.name)
    else return collector.start(action.links)
    return null
  })
  const savedPages = await openSavedPages(browserFile(), visitsFile())
  ipcMain.handle('browser:history', (event) => (fromMainWindow(event.sender) ? savedPages.history() : []))
  ipcMain.handle('browser:history-clear', (event) => {
    if (!fromMainWindow(event.sender)) return
    savedPages.clearHistory()
    browser?.forgetClosed()
  })
  ipcMain.handle('browser:state', () => browser?.state() ?? { url: '', canGoBack: false, canGoForward: false, loading: false, zoom: 100, tabs: [], activeTab: 0, bookmarks: savedPages.bookmarks() })
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('update:state', () => updates.state())
  ipcMain.handle('update:check', () => updates.check())
  ipcMain.handle('update:download', () => updates.download())
  ipcMain.handle('update:install', () => updates.install())
  // The start screen's cross: the update stops and the app opens.
  ipcMain.handle('update:cancel', () => startUpdate?.cross())
  const ublock = startUblock(ublockShim, (state) => {
    if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.send('adblock:state', state)
  })
  adblock = ublock.blocker
  ipcMain.handle('adblock:state', () => adblock?.state())
  ipcMain.handle('adblock:retry', (event) => (fromMainWindow(event.sender) ? adblock?.retry() : undefined))
  try {
    const settings = await loadSettings(settingsFile())
    applyTraySetting(settings.closeToTray)
    songs.setLimit(settings.downloadsAtOnce)
    downloadMessage = settings.downloadMessage
    homePage = settings.homePage
    autoUpdate = settings.autoUpdate
    theme = settings.theme
    loud.setEnabled(settings.equalLoudness)
    autoCollect.setEnabled(settings.autoCollect, shownAddress())
    // Not awaited: the window must not wait for uBlock, which is fetched at the first start.
    void adblock.setEnabled(settings.adBlock)
  } catch (error) {
    console.error('Could not read the settings at start', error)
  }
  if (!autoUpdate || !canLook) {
    openApp()
    lookLater()
    return
  }
  // "Install updates automatically": the start screen comes first and opens the app only when no update installs.
  startUpdate = createStartUpdate(updates, {
    showScreen: () => startScreen.open(),
    screenSeen: () => startScreen.seen(),
    closeScreen: () => startScreen.close(),
    openApp,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  })
  startUpdate.run().catch((error: unknown) => {
    console.error('The update at start failed', error)
    startUpdate?.cross()
  })

  /** The main window and everything that lives in it. Called once, at start or after the start screen. */
  function openApp(): void {
    const window = createWindow()
    mainWindow = window
    const keys = createAppKeys({
      window,
      browser: () => browser,
      onBrowserPage: () => browserPageOpen,
      tell: (command) => window.webContents.send('browser:command', command),
      closeMenu: () => mediaMenu?.close(),
    })
    keys.listen(window.webContents)
    // Only the app check may change the start page (and only in a development run, never in the installed program).
    const testHome = app.isPackaged ? undefined : process.env['BRITA_TEST_BROWSER_HOME']
    browser = createBrowserPane(window, {
      home: () => homePage || (testHome ?? HOME_URL),
      pages: savedPages,
      media,
      onTab: (contents) => {
        ublock.watchTab(contents)
        keys.listen(contents)
      },
      onState: (state) => {
        songs?.pageChanged()
        autoCollect.pageShown(shownAddress())
        shownPlaylist?.pageShown(shownAddress())
        pageCard.refresh()
        if (!window.isDestroyed()) window.webContents.send('browser:state', state)
      },
      onFind: (state) => window.webContents.send('browser:find-state', state),
      onPageClick: () => mediaMenu?.close(),
      onCollect: (link) => tellPerson(collector?.add([link])),
    })
    mediaMenu = createMediaMenu(window, {
      preload: path.join(__dirname, '../preload/index.js'),
      load(contents) {
        const devUrl = process.env['ELECTRON_RENDERER_URL']
        if (devUrl) void contents.loadURL(`${devUrl}/media.html`)
        else void contents.loadFile(path.join(__dirname, '../renderer/media.html'))
        keys.listen(contents)
      },
      onClose: () => undefined,
    })
    video = createVideoRemote(() => browser?.contents() ?? null, (state) => {
      if (!window.isDestroyed()) window.webContents.send('video:state', state)
    })
    window.on('closed', () => video?.stop())
    // The music plays in the main window, so a mini player without it would show a song that is gone.
    window.on('closed', () => mini.close())
    thumbar = createThumbar(window, {
      previous: () => sendMediaKey('previous'),
      'play-pause': () => sendMediaKey('play-pause'),
      next: () => sendMediaKey('next'),
    })
    if (USE_GLOBAL_MEDIA_KEYS) registerMediaKeys(window)
  }
})

app.on('will-quit', () => {
  songs?.stopAll()
  globalShortcut.unregisterAll()
  watcher.close()
  videoWatcher.close()
})
app.on('window-all-closed', () => app.quit())
