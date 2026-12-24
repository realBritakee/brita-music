/** What is read from a music file's tags. Empty text means the file does not say. */
export interface Details {
  title: string
  artist: string
  album: string
  /** Length in seconds, or null if the file does not tell. */
  duration: number | null
}

export interface Song extends Details {
  /** Full file path. It also identifies the song. */
  path: string
  /** File extension in lower case, without the dot. */
  ext: string
  /** Key of the playlist the song belongs to, or null if it lies directly in a music folder. */
  playlist: string | null
}

export interface Playlist {
  /** The name in lower case, so the same name in two music folders becomes one playlist. */
  key: string
  name: string
}

export interface Library {
  folders: string[]
  playlists: Playlist[]
  songs: Song[]
  /** Folders that could not be read, for example because of missing rights. */
  unreadable: string[]
  /** Music folders that do not exist right now, for example because the drive is not connected. */
  missing: string[]
}

/** A folder tile of the Videos page. `picture` is the path of a video inside it whose picture stands for it, or null. */
export interface VideoFolderTile {
  name: string
  path: string
  picture: string | null
}

/** What the Videos page shows for one folder: its subfolders and its videos (as songs: title is the file name). */
export interface VideoListing {
  /** The opened folder. */
  folder: string
  /** From the video folder down to the opened folder, for the path at the top. */
  trail: VideoFolderTile[]
  folders: VideoFolderTile[]
  videos: Song[]
  /** Plain words if the folder could not be read, else null. */
  problem: string | null
}

/** The answer to "New playlist": the folder was made, or a plain-words reason why not. */
export type CreateResult = { ok: true; name: string } | { ok: false; message: string }

/** What happened after something was dropped on the window. `message` is plain words for the person, or null if there is nothing to say. */
export interface DropResult {
  /** Music folders that were added. */
  added: number
  /** Songs that were copied into a playlist. */
  copied: number
  message: string | null
}

/** How far the background reading of song details has come. */
export interface Progress {
  done: number
  total: number
}

export type RepeatMode = 'off' | 'all' | 'one'

/** At start, shuffle (or repeat) is either what it was last time or a fixed value. */
export type ShuffleAtStart = 'remember' | 'on' | 'off'
export type RepeatAtStart = 'remember' | RepeatMode

/** What the person chooses on the settings page. */
export interface Preferences {
  /** Continue with the last song as soon as the app starts; otherwise it waits paused. */
  startPlaying: boolean
  /** Seconds a song must have played before "previous" restarts it instead of going back. 0 means never restart. */
  restartAfter: number
  shuffleAtStart: ShuffleAtStart
  repeatAtStart: RepeatAtStart
  /** Closing the window keeps the music playing and leaves a tray icon; otherwise closing quits. */
  closeToTray: boolean
  /** Ads and trackers are blocked in the Browser page. */
  adBlock: boolean
  /** How many downloads may run at the same time. */
  downloadsAtOnce: number
  /** A Windows message when the whole download queue has finished. */
  downloadMessage: boolean
  /** The address a new tab of the Browser page opens, or '' for YouTube. */
  homePage: string
  /** Every video opened in the Browser page goes into the link collector (nothing is downloaded until it is started). */
  autoCollect: boolean
  /** A version found at start is downloaded and installed on a start screen before the app opens. */
  autoUpdate: boolean
  /** The look of every window: "Kira Classic" or "Kira Pro". */
  theme: ThemeName
  /** Loud songs are turned down to a common level. The files stay as they are. */
  equalLoudness: boolean
}

/** The themes the app offers; each is one set of tokens in the styles (DESIGN.md). */
export type ThemeName = 'classic' | 'pro'

/** What the player remembers between starts. */
export interface Settings extends Preferences {
  /** 0 (silent) to 1 (full). */
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  /** Path of the song that was loaded when the app closed, or null. */
  lastSong: string | null
  /** The sound output the person picked (a device id of the browser), or '' for the system default. */
  outputDevice: string
}

/** How often a song was played and when it was played last (milliseconds since 1970). */
export interface Play {
  /** Full file path of the song. */
  path: string
  count: number
  last: number
}

/** A keyboard media key, pressed while any program has the focus. */
export type MediaKey = 'play-pause' | 'next' | 'previous' | 'stop'

/** What the window tells the tray, the taskbar and the mini player about the player. */
export interface PlaybackReport {
  playing: boolean
  /** The loaded song, or null if none is loaded. `path` is the song's file path ('' if unknown); it names the song's cover. */
  song: { title: string; artist: string; path: string } | null
}

/** The buttons of the mini player. The main window carries them out, like a media key. */
export type MiniKey = 'previous' | 'play-pause' | 'next'

/**
 * Where the check for a new version stands. `none` and `error` only appear after the person pressed
 * "Check for updates"; a check at start stays silent unless it finds a new version.
 */
export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'none' }
  /** `problem` is set when a download of this version failed; the person can try again. */
  | { kind: 'available'; version: string; problem?: string }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string }

/** Where the ad blocker of the Browser page stands. */
export interface AdblockState {
  /** The setting is on. */
  enabled: boolean
  /** uBlock Origin is running. */
  blocking: boolean
  /** uBlock Origin is being fetched or started. */
  working: boolean
  /** The version of uBlock Origin the app uses. */
  version: string
  /** Plain words about what went wrong, or null. */
  problem: string | null
}

/** A bookmark or a pinned tab of the Browser page. */
export interface SavedPage {
  url: string
  title: string
}

/** One entry of the browser history; `at` is when it was visited last (milliseconds since 1970). */
export interface Visit extends SavedPage {
  at: number
}

export type MediaKind = 'video' | 'audio'

/** A video sent in pieces: HLS (a `.m3u8` list) or DASH (a `.mpd` list). It is saved as one MP4 by the downloader. */
export type StreamKind = 'hls' | 'dash'

/** A media file found in the Browser page. `name` is the file name without extension. */
export interface MediaItem {
  id: number
  kind: MediaKind
  ext: string
  url: string
  size: number | null
  name: string
  /** A small picture of the page as a data address, or null. */
  thumbnail: string | null
  /** Set for a stream in pieces; `url` is then the address of its list. */
  stream?: StreamKind
}

/** The files one tab delivered. */
export interface MediaGroup {
  tabId: number
  title: string
  items: MediaItem[]
}

/**
 * `collect` puts a found file into the link collector, `collect-all` every found file, `collect-page` the YouTube
 * video the Browser shows.
 */
export type MediaAction =
  | { type: 'collect' | 'copy'; id: number }
  | { type: 'rename'; id: number; name: string }
  | { type: 'collect-all' | 'clear' }
  /** `format` is what the video is saved as later. */
  | { type: 'collect-page'; format?: DownloadFormat }

/** The head of the download menu: the page the Browser shows. `picture` is a small data address, or null. */
export interface MediaPageCard {
  title: string
  picture: string | null
  /** Set when the page asked for a copy protection (DRM) key: its media cannot be saved. */
  protected?: true
}

/** `toggle` is the star: it adds or removes the bookmark of the shown page. `menu` opens a bookmark's right-click menu. */
export type BookmarkAction =
  | { type: 'toggle' }
  | { type: 'remove' | 'menu'; url: string }
  | { type: 'rename'; url: string; title: string }
  /** Dragged to another place in the bar; `to` counts from 0. */
  | { type: 'move'; url: string; to: number }

/** What the Browser page's view shows right now. `url` is empty before the view has started. */
export interface BrowserState {
  /** The open tabs, left to right; pinned ones come first. */
  tabs: { id: number; title: string; pinned: boolean; sound: 'playing' | 'muted' | null }[]
  bookmarks: SavedPage[]
  activeTab: number
  url: string
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  /** The size of the shown page in percent; 100 is normal. */
  zoom: number
}

/** A rectangle in window pixels: where the browser view sits on the Browser page. */
export interface BrowserBounds {
  x: number
  y: number
  width: number
  height: number
}

export type BrowserMove = 'back' | 'forward' | 'reload' | 'zoom-reset'

/** The search in the shown page: the words, how many matches there are and which one is marked (counted from 1). */
export interface FindState {
  text: string
  matches: number
  current: number
}

/** What the find bar asks for: other words, a step to another match, or its end. */
export type FindAction = { type: 'text'; text: string } | { type: 'next' | 'previous' | 'close' }

/**
 * What a key press asks of the screen: `page` shows the web page again (the history list goes), `address` and
 * `new-tab` put the cursor into the address bar, `history` opens or closes the list, `downloads` opens that page,
 * `find` puts the cursor into the find bar.
 */
export type BrowserCommand = 'page' | 'address' | 'new-tab' | 'history' | 'downloads' | 'find'

/** `menu` opens the right-click menu of a tab (pin or unpin, close); `mute` turns a tab's sound off or on again. */
export type BrowserTabAction = { type: 'new' } | { type: 'select' | 'close' | 'pin' | 'unpin' | 'menu' | 'mute'; id: number }

/** The video that plays in the Browser page, as the page reports it. */
export interface VideoState {
  title: string
  playing: boolean
  time: number
  duration: number
  volume: number
  muted: boolean
  /** YouTube offers a next (or previous) video on this page. */
  canNext: boolean
  canPrevious: boolean
}

/** What the player bar, the media keys and the taskbar buttons can ask the video to do. */
export type VideoCommand =
  | { type: 'toggle' }
  | { type: 'pause' }
  | { type: 'mute' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'seek'; seconds: number }
  | { type: 'volume'; volume: number }

/** The download helper (yt-dlp) in the app's data folder. */
export type DownloaderState =
  | { kind: 'missing' }
  | { kind: 'working'; what: 'download' | 'update' }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string }

/** The second helper, ffmpeg, which joins the picture and the sound of a video. It is fetched once and never updated by the app. */
export type FfmpegState =
  | { kind: 'missing' }
  | { kind: 'working' }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string }

/** What a download saves: only the sound as an M4A song, or the picture with the sound as an MP4 music video. */
export type DownloadKind = 'audio' | 'video'

/** The file type a download is saved as: a video (picture and sound) or a song (sound only). See `shared/formats.ts`. */
export type DownloadFormat = 'mp4' | 'mkv' | 'webm' | 'm4a' | 'mp3' | 'opus' | 'ogg'

/** One entry of the Downloads page. Sizes are bytes, `speed` is bytes per second, `eta` is seconds; null while unknown. */
export interface DownloadItem {
  id: number
  name: string
  kind: DownloadKind
  status: 'waiting' | 'downloading' | 'done' | 'failed'
  received: number | null
  total: number | null
  speed: number | null
  eta: number | null
  /** True when the song was in Downloads before, so nothing was written. */
  already: boolean
  /** Plain words about why it failed, or null. */
  message: string | null
  /** Where it is saved, in plain words, such as `the video folder “Videos”`; absent means the playlist Downloads or Music Videos. */
  where?: string
  /** Set when "Download again" replaced an older file of the same name. */
  replaced?: true
  /** The entry can be started again with "Download again" (a video saved by the downloader, not a found file). */
  again?: true
}

/** One link waiting in the link collector until it is started. */
export interface CollectorEntry {
  /** The clean video address; it also names the entry. */
  link: string
  /** The video's title, or null until it is read. */
  title: string | null
  /** Length in seconds, or null while unknown. */
  duration: number | null
  /** A small picture of the video as a data address, or null. */
  picture: string | null
  /** What it is saved as; a collector list of 0.4.17 or older is read as M4A (song) or MP4 (video). */
  format: DownloadFormat
  /** `reading` while title and length are fetched; `problem` when that failed (`message` says why; it can still be started). */
  state: 'reading' | 'ready' | 'problem'
  message: string | null
  /**
   * Set for a song of a playlist: it is saved into a folder named after the playlist, numbered by `position`.
   * A playlist link that is not read yet is an entry of its own, without this, whose `link` is the playlist address.
   */
  list?: PlaylistPlace
  /**
   * Set for a media file found in the Browser: `link` is the file's own address, `title` its file name without
   * extension. It is saved as it is (no format choice, no downloader); `format` only says video or sound.
   */
  file?: FoundFile
  /**
   * A folder of its own, chosen with "Save into folder…": a clean Windows folder name. Started, it is saved into
   * `<first video folder>\Downloads\<folder>` (a video) or `<first music folder>\<folder>` (sound), in place of the usual folder.
   */
  folder?: string
  /** Set by "Fix names" for an episode: it is saved into `Downloads\<show>\Season NN`. A `folder` of its own wins. */
  series?: SeriesPlace
  /** The person or "Fix names" named it: the title is then also the file name, and reading does not replace it. */
  named?: true
}

/** The show and season an episode belongs to; `show` is a clean Windows folder name. */
export interface SeriesPlace {
  show: string
  season: number
}

/** What the collector keeps of a media file found in the Browser. */
export interface FoundFile {
  /** The page's site, sent along when the file is fetched. */
  referer: string
  /** Without the dot. */
  ext: string
  kind: MediaKind
  size: number | null
  /** Set for a stream in pieces; the entry's `link` is then the address of its list. */
  stream?: StreamKind
}

/** Where a collected song sits in its playlist. */
export interface PlaylistPlace {
  /** The playlist's id; songs with the same id form one group. */
  id: string
  title: string
  /** Its place in the playlist, from 1. */
  position: number
  /** How many songs the playlist has. */
  total: number
}

export type CollectorAction =
  /** Every video link on the clipboard. */
  | { type: 'paste' }
  | { type: 'remove' | 'start'; links: string[] }
  /** "Fix names": series and films get their proper names. */
  | { type: 'tidy'; links: string[] }
  | { type: 'rename'; links: string[]; name: string }
  | { type: 'format'; links: string[]; format: DownloadFormat }
  /** Gives the entries a folder of their own; an empty name takes it off. */
  | { type: 'folder'; links: string[]; name: string }

/** What "Download again" works on: an entry of the Downloads page, or a song file of the library. */
export type RedownloadTarget = { type: 'download'; id: number } | { type: 'song'; path: string }

/** What the Browser page says about the song of the video it shows. */
export type SongDownloadState =
  /** `canSave` is true while the browser shows a single video (the main process decides; the page only shows it). */
  | { kind: 'idle'; canSave: boolean }
  /** This video is in the list and waits for a free place. */
  | { kind: 'waiting'; title: string | null }
  /** `percent` is null until the helper knows the size. */
  | { kind: 'working'; title: string | null; percent: number | null }
  /** `already` is true when the song was in Downloads before, so nothing was written. */
  | { kind: 'done'; name: string; already: boolean; /** Set only for a music video. */ video?: true; /** As `DownloadItem.where`. */ where?: string }
  | { kind: 'error'; message: string }

/** The YouTube playlist the shown page belongs to, for the download menu. */
export type ShownPlaylistState =
  | { kind: 'none' }
  | { kind: 'reading' }
  /** `songs` can be saved; `total` also counts private and deleted ones. */
  | { kind: 'ready'; title: string; songs: number; total: number }
  | { kind: 'problem'; message: string }

/** What the download menu does with the whole shown playlist. */
export interface PlaylistAction {
  type: 'download' | 'collect'
  format: DownloadFormat
}

export interface BritaApi {
  /** The remembered library, at once. The fresh one follows through onLibrary. */
  loadLibrary(): Promise<Library>
  /** Opens the folder window. True if a folder was chosen; the library then arrives through onLibrary. */
  addFolder(): Promise<boolean>
  /** Makes the app forget a music folder. The folder and its files on the PC stay untouched. The fresh library arrives through onLibrary. */
  removeFolder(folder: string): Promise<void>
  /** Makes a new, empty folder called `name` inside the music folder `folder`. The playlist then arrives through onLibrary. */
  createPlaylist(folder: string, name: string): Promise<CreateResult>
  /** The file paths of files dropped on the window (the browser hides them; this reads them). */
  pathsOf(files: File[]): string[]
  /**
   * Handles a drop. Without `playlist`, dropped folders become music folders. With a playlist key, dropped songs
   * are copied into that playlist's folder. Nothing is moved or overwritten. The library then arrives through onLibrary.
   */
  dropItems(paths: string[], playlist: string | null): Promise<DropResult>
  /** Opens Windows Explorer with the song's file selected. False if the file is gone or is not a song of the library. */
  showInFolder(path: string): Promise<boolean>
  /** Puts the song's file path on the clipboard. False if it is not a song of the library. */
  copyPath(path: string): Promise<boolean>
  loadSettings(): Promise<Settings>
  saveSettings(settings: Settings): void
  /** "Equal loudness": the factor for the player's volume for this song, 0 to 1. Measures the song first if needed; `ahead` marks the song after the playing one, which waits its turn. */
  loudness(path: string, ahead?: boolean): Promise<number>
  /** The paths of the songs the person gave a heart. They are kept in the app's own data folder. */
  loadFavorites(): Promise<string[]>
  saveFavorites(songs: string[]): void
  /** How often each song was played, and when last. They are kept in the app's own data folder. */
  loadHistory(): Promise<Play[]>
  saveHistory(plays: Play[]): void
  /** The folder where the app keeps its own files (library list, settings, window position). */
  dataFolder(): Promise<string>
  /** The version of the running program, for example "0.2.0". */
  appVersion(): Promise<string>
  /** Where the update check stands right now. Later changes arrive through onUpdate. */
  updateState(): Promise<UpdateState>
  /** Looks for a newer version because the person asked. The answer arrives through onUpdate. */
  checkForUpdates(): Promise<void>
  /** Downloads the version that was found. Only the person's click starts this. */
  downloadUpdate(): Promise<void>
  /** Closes the program, installs the downloaded version and starts it again. */
  installUpdate(): Promise<void>
  /** The start screen's cross: the update stops and the app opens. */
  cancelUpdate(): Promise<void>
  onUpdate(listener: (state: UpdateState) => void): () => void
  /** Where the ad blocker stands. Later changes arrive through onAdblock. */
  adblockState(): Promise<AdblockState>
  /** Gets and starts the ad blocker again because the person asked. */
  retryAdblock(): Promise<void>
  onAdblock(listener: (state: AdblockState) => void): () => void
  /** Shows the browser view at this place in the window (the first call opens youtube.com). Call again when the place changes. */
  placeBrowser(bounds: BrowserBounds): void
  /** Hides the browser view and pauses its video. */
  hideBrowser(): void
  /** Says whether the Browser page is open, so its keys only work there. */
  browserPageOpen(open: boolean): void
  /** A key pressed anywhere in the window asks for something on the screen. */
  onBrowserCommand(listener: (command: BrowserCommand) => void): () => void
  /** A click on the "downloads are done" message asks for the Downloads page. */
  onOpenDownloads(listener: () => void): () => void
  /** The main process has something to say in the player bar, for example that the link collector is full. */
  onNotice(listener: (message: string) => void): () => void
  /** Back, forward, reload or the normal size in the browser view. */
  moveBrowser(move: BrowserMove): void
  /** Searches in the shown page. The count arrives through onFind. */
  findBrowser(action: FindAction): void
  /** The search in the shown page; null when it ended. */
  onFind(listener: (state: FindState | null) => void): () => void
  /** Opens, shows, closes, pins or unpins a tab of the Browser page. */
  tabBrowser(action: BrowserTabAction): void
  /** Adds, removes or renames a bookmark, or opens its right-click menu. The new list arrives through onBrowser. */
  bookmarkBrowser(action: BookmarkAction): void
  /** "Rename" in a bookmark's right-click menu: the bar opens the name field of this bookmark's address. */
  onBookmarkEdit(listener: (url: string) => void): () => void
  /** The pages visited in the Browser page, newest first. */
  browserHistory(): Promise<Visit[]>
  clearBrowserHistory(): Promise<void>
  /** Opens the typed text in the browser view: a web address as it is, other words as a YouTube search. False if it cannot be opened. */
  goBrowser(text: string): Promise<boolean>
  /** Tells the video in the browser what to do (play or pause, seek, volume, next, previous). */
  controlVideo(command: VideoCommand): void
  /** The video in the browser, about twice a second while there is one; null when there is none. */
  onVideo(listener: (state: VideoState | null) => void): () => void
  /** Where the download helper stands. Later changes arrive through onDownloader. */
  downloaderState(): Promise<DownloaderState>
  /** Fetches the helper from its official address and checks its fingerprint. Only the person's click starts this. */
  getDownloader(): Promise<void>
  onDownloader(listener: (state: DownloaderState) => void): () => void
  /** Where ffmpeg (the second helper, needed for music videos) stands. Later changes arrive through onFfmpeg. */
  ffmpegState(): Promise<FfmpegState>
  /** Fetches ffmpeg from its official address and checks its fingerprint. Only the person's click starts this. */
  getFfmpeg(): Promise<void>
  onFfmpeg(listener: (state: FfmpegState) => void): () => void
  /** Where saving a song stands. Later changes arrive through onSongDownload. */
  songDownloadState(): Promise<SongDownloadState>
  /**
   * Adds the video the browser shows to the downloads, saved as `format` (M4A by default). A song goes into the playlist
   * Downloads, a video into Downloads of the video folder or the playlist Music Videos; every format but M4A needs ffmpeg.
   * Only the person's click starts this; the address is the browser's own.
   */
  downloadSong(format?: DownloadFormat): Promise<void>
  onSongDownload(listener: (state: SongDownloadState) => void): () => void
  /** The playlist of the page the Browser shows. Later changes arrive through onShownPlaylist. */
  shownPlaylist(): Promise<ShownPlaylistState>
  onShownPlaylist(listener: (state: ShownPlaylistState) => void): () => void
  /** Puts every song of the shown playlist into the downloads or the link collector. Plain words if not all could go, else null. */
  playlistAction(action: PlaylistAction): Promise<string | null>
  /** The entries of the Downloads page, oldest first. Later changes arrive through onDownloads. */
  downloadsList(): Promise<DownloadItem[]>
  onDownloads(listener: (items: DownloadItem[]) => void): () => void
  /** Stops a waiting or running download and takes it off the list. */
  cancelDownload(id: number): void
  /** Takes finished and failed entries off the list. The saved songs stay. */
  clearDownloads(): void
  /** Opens Windows Explorer with the saved song selected. False if the file is gone. */
  showDownload(id: number): Promise<boolean>
  /**
   * Saves a finished or failed download, or a song the app once saved, again. A file that is there is replaced only
   * when the new one is complete. Plain words if it cannot start, else null.
   */
  redownload(target: RedownloadTarget): Promise<string | null>
  /** True when the app knows the link this song file was saved from, so "Download again" can be offered. */
  canRedownload(path: string): Promise<boolean>
  /** The links in the link collector, oldest first. Later changes arrive through onCollector. */
  collectorList(): Promise<CollectorEntry[]>
  onCollector(listener: (entries: CollectorEntry[]) => void): () => void
  /** Adds, removes, changes or starts collector entries. Plain words when there is something to say, else null. */
  collect(action: CollectorAction): Promise<string | null>
  /** The media files found in the Browser page, grouped by tab. Later changes arrive through onMedia. */
  mediaList(): Promise<MediaGroup[]>
  onMedia(listener: (groups: MediaGroup[]) => void): () => void
  /** Puts a found file (or all, or the shown YouTube video) into the link collector, renames or copies one, or empties the list. */
  mediaAction(action: MediaAction): void
  /** Title and picture of the page the Browser shows, for the download menu's head. Later changes arrive through onMediaPage. */
  mediaPage(): Promise<MediaPageCard>
  onMediaPage(listener: (card: MediaPageCard) => void): () => void
  /** Opens the floating download menu with its right top corner at this place in the window, or closes it. */
  toggleMediaMenu(anchor: { right: number; top: number }): void
  closeMediaMenu(): void
  browserState(): Promise<BrowserState>
  onBrowser(listener: (state: BrowserState) => void): () => void
  /** Tells the tray menu, the taskbar and the mini player whether music plays and which song is loaded. */
  reportPlayback(report: PlaybackReport): void
  /** Opens the mini player, or brings it forward if it is open. */
  openMiniPlayer(): void
  /** Closes the mini player. The music goes on. */
  closeMiniPlayer(): void
  /** Brings the main window back (from the tray or from behind other windows). */
  showMainWindow(): void
  /** What the player last reported, for the mini player to start from. Later changes arrive through onPlayback. */
  playbackState(): Promise<PlaybackReport>
  onPlayback(listener: (report: PlaybackReport) => void): () => void
  /** The saved theme, for the mini player and the download menu to start from. Later changes arrive through onTheme. */
  theme(): Promise<ThemeName>
  onTheme(listener: (theme: ThemeName) => void): () => void
  /** A button of the mini player: the main window plays, pauses or skips. */
  controlPlayer(key: MiniKey): void
  /** Called when a media key is pressed (or a tray menu entry is chosen). Returns a function that stops listening. */
  onMediaKey(listener: (key: MediaKey) => void): () => void
  /** The video folders, in the order they were added. The first one gets downloaded music videos. */
  videoFolders(): Promise<string[]>
  /** Opens the folder window for a video folder. The new list, or null if nothing was chosen. */
  addVideoFolder(): Promise<string[] | null>
  /** Makes the app forget a video folder; the files stay. Returns the new list. */
  removeVideoFolder(folder: string): Promise<string[]>
  /** The subfolders and videos of a folder inside a video folder. */
  listVideos(folder: string): Promise<VideoListing>
  /** Called when something inside a video folder changed. Returns a function that stops listening. */
  onVideosChanged(listener: () => void): () => void
  /** Called when a fresh library is ready. Returns a function that stops listening. */
  onLibrary(listener: (library: Library) => void): () => void
  /** Called while song details are read. null means reading is finished. */
  onProgress(listener: (progress: Progress | null) => void): () => void
  songUrl(path: string): string
  coverUrl(path: string): string
}
