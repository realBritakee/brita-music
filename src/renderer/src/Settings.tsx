import { useEffect, useState } from 'react'
import { Download, FolderMinus, FolderPlus, RefreshCw, RotateCw, Settings as SettingsIcon } from 'lucide-react'
import { startPageFrom } from '../../shared/address'
import { DOWNLOADS_AT_ONCE_CHOICES, RESTART_CHOICES, THEME_NAMES } from '../../shared/choices'
import type { AdblockState, RepeatAtStart, ShuffleAtStart, ThemeName } from '../../shared/types'
import { folderLabels } from './queue'
import { useMusic } from './store'

export function AddFolderButton({ primary }: { primary: boolean }) {
  const addFolder = useMusic((state) => state.addFolder)
  const loading = useMusic((state) => state.loading)
  const kind = primary ? 'btn-primary' : 'btn-secondary'
  return (
    <button type="button" className={`btn ${kind}`} onClick={() => void addFolder()} disabled={loading}>
      <FolderPlus className="i" aria-hidden />
      {loading ? 'Reading folder' : 'Add folder'}
    </button>
  )
}

/** The added music or video folders, each with a button that makes the app forget it. The files stay on the PC. */
function FolderList({ folders, missing, removeFolder, none }: { folders: string[]; missing: string[]; removeFolder: (folder: string) => Promise<void>; none: string }) {
  const [asking, setAsking] = useState<string | null>(null)
  if (folders.length === 0) return <p className="muted">{none}</p>
  const labels = folderLabels(folders)

  return (
    <ul className="folder-list">
      {folders.map((folder, index) => (
        <li key={folder} className="folder">
          {asking === folder ? (
            <>
              <p className="folder-ask">Remove “{labels[index]}” from Kira Music? Your files stay where they are.</p>
              <div className="folder-buttons">
                <button type="button" className="btn btn-secondary btn-small" onClick={() => { setAsking(null); void removeFolder(folder) }}>Remove</button>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => setAsking(null)}>Keep</button>
              </div>
            </>
          ) : (
            <>
              <span className="folder-name" title={folder}>{labels[index]}</span>
              {missing.includes(folder) && <span className="badge warn" title="This folder cannot be found right now.">Not found</span>}
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove folder ${labels[index]}`}
                title="Remove this folder from Kira Music"
                onClick={() => setAsking(folder)}
              >
                <FolderMinus className="i" aria-hidden />
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

interface Option {
  value: string
  label: string
}

/** A labelled list of choices. The label sits above the list. */
function ChoiceField({ id, label, hint, value, options, onChange }: {
  id: string
  label: string
  hint: string
  value: string
  options: Option[]
  onChange: (value: string) => void
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <p className="field-hint">{hint}</p>
    </div>
  )
}

const START_OPTIONS: Option[] = [
  { value: 'paused', label: 'Wait until I press play' },
  { value: 'playing', label: 'Continue with the last song' },
]
const RESTART_OPTIONS: Option[] = RESTART_CHOICES.map((seconds) => ({
  value: String(seconds),
  label: seconds === 0 ? 'Never, always go to the previous song' : `${seconds} seconds`,
}))
const SHUFFLE_OPTIONS: Option[] = [
  { value: 'remember', label: 'Like last time' },
  { value: 'on', label: 'Always on' },
  { value: 'off', label: 'Always off' },
]
const REPEAT_OPTIONS: Option[] = [
  { value: 'remember', label: 'Like last time' },
  { value: 'off', label: 'Off' },
  { value: 'all', label: 'Repeat the whole list' },
  { value: 'one', label: 'Repeat one song' },
]

const CLOSE_OPTIONS: Option[] = [
  { value: 'quit', label: 'Quit Kira Music' },
  { value: 'tray', label: 'Keep playing in the tray' },
]

function PlaybackSettings() {
  const prefs = useMusic((state) => state.prefs)
  const setPreference = useMusic((state) => state.setPreference)
  return (
    <section className="panel" aria-labelledby="settings-playback">
      <h2 id="settings-playback">Playback</h2>
      <ChoiceField
        id="setting-start"
        label="When Kira Music starts"
        hint="It always loads the song you listened to last."
        value={prefs.startPlaying ? 'playing' : 'paused'}
        options={START_OPTIONS}
        onChange={(value) => setPreference('startPlaying', value === 'playing')}
      />
      <ChoiceField
        id="setting-restart"
        label="The previous button restarts a song after"
        hint="Before that time it goes back one song."
        value={String(prefs.restartAfter)}
        options={RESTART_OPTIONS}
        onChange={(value) => setPreference('restartAfter', Number(value))}
      />
      <ChoiceField
        id="setting-shuffle"
        label="Shuffle at start"
        hint="“Like last time” keeps what you used when you closed the app."
        value={prefs.shuffleAtStart}
        options={SHUFFLE_OPTIONS}
        onChange={(value) => setPreference('shuffleAtStart', value as ShuffleAtStart)}
      />
      <ChoiceField
        id="setting-repeat"
        label="Repeat at start"
        hint="“Like last time” keeps what you used when you closed the app."
        value={prefs.repeatAtStart}
        options={REPEAT_OPTIONS}
        onChange={(value) => setPreference('repeatAtStart', value as RepeatAtStart)}
      />
      <ChoiceField
        id="setting-close"
        label="When I close the window"
        hint="In the tray, the music keeps playing and an icon near the clock opens the window again. Windows may hide the icon under the small arrow."
        value={prefs.closeToTray ? 'tray' : 'quit'}
        options={CLOSE_OPTIONS}
        onChange={(value) => setPreference('closeToTray', value === 'tray')}
      />
    </section>
  )
}

const ADBLOCK_OPTIONS: Option[] = [
  { value: 'on', label: 'Block ads and trackers' },
  { value: 'off', label: 'Do not block' },
]
const AUTO_UPDATE_OPTIONS: Option[] = [
  { value: 'off', label: 'Off, ask me first' },
  { value: 'on', label: 'Download new versions by themselves' },
]

const AUTO_COLLECT_OPTIONS: Option[] = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'Collect every video I open in the Browser' },
]

/** One plain sentence about the ad blocker; empty when there is nothing to say. */
function adblockText(state: AdblockState): string {
  if (!state.enabled) return ''
  if (state.working) return 'Getting uBlock Origin ready.'
  return state.blocking ? `uBlock Origin ${state.version} is on.` : ''
}

const AT_ONCE_OPTIONS: Option[] = DOWNLOADS_AT_ONCE_CHOICES.map((count) => ({ value: String(count), label: String(count) }))

/** The address a new tab opens. It is saved when the field is left or Enter is pressed; the label sits above it. */
function StartPageField() {
  const saved = useMusic((state) => state.prefs.homePage)
  const setPreference = useMusic((state) => state.setPreference)
  const [typed, setTyped] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)

  const save = () => {
    if (typed === null) return
    const address = startPageFrom(typed)
    setWrong(address === null)
    if (address === null) return
    setPreference('homePage', address)
    setTyped(null)
  }

  return (
    <form className="field" onSubmit={(event) => { event.preventDefault(); save() }}>
      <label htmlFor="setting-home-page">Start page</label>
      <input
        id="setting-home-page"
        type="text"
        value={typed ?? saved}
        placeholder="youtube.com"
        spellCheck={false}
        aria-invalid={wrong ? 'true' : undefined}
        onChange={(event) => { setTyped(event.target.value); setWrong(false) }}
        onBlur={save}
      />
      {wrong && <p className="field-error" role="alert">That is not a web address.</p>}
      <p className="field-hint">A new tab opens this page. Leave it empty for YouTube.</p>
    </form>
  )
}

function BrowserSettings() {
  const adBlock = useMusic((state) => state.prefs.adBlock)
  const atOnce = useMusic((state) => state.prefs.downloadsAtOnce)
  const autoCollect = useMusic((state) => state.prefs.autoCollect)
  const setPreference = useMusic((state) => state.setPreference)
  const [state, setState] = useState<AdblockState | null>(null)
  useEffect(() => {
    const stop = window.brita.onAdblock(setState)
    window.brita.adblockState().then(setState).catch((error: unknown) => console.error('Could not read the ad blocker state', error))
    return stop
  }, [])
  const text = state === null ? '' : adblockText(state)
  const problem = state !== null && state.enabled && !state.working ? state.problem : null
  return (
    <section className="panel" aria-labelledby="settings-browser">
      <h2 id="settings-browser">Browser</h2>
      <StartPageField />
      <ChoiceField
        id="setting-adblock"
        label="Ads and trackers"
        hint="Done by uBlock Origin. Reload the page in the Browser to see a change. Some pages may not work with blocking on."
        value={adBlock ? 'on' : 'off'}
        options={ADBLOCK_OPTIONS}
        onChange={(value) => setPreference('adBlock', value === 'on')}
      />
      {text !== '' && <p className="update-text adblock-text" role="status">{text}</p>}
      {problem !== null && <p className="message err adblock-problem" role="alert">{problem}</p>}
      {problem !== null && (
        <div className="folder-buttons">
          <button type="button" className="btn btn-secondary adblock-retry" onClick={() => void window.brita.retryAdblock()}>
            <RefreshCw className="i" aria-hidden />
            Try again
          </button>
        </div>
      )}
      <ChoiceField
        id="setting-at-once"
        label="Downloads at the same time"
        hint="The others wait on the Downloads page until one is done."
        value={String(atOnce)}
        options={AT_ONCE_OPTIONS}
        onChange={(value) => setPreference('downloadsAtOnce', Number(value))}
      />
      <ChoiceField
        id="setting-auto-collect"
        label="Auto collect"
        hint="Every YouTube video you open in the Browser goes into the link collector. Nothing is downloaded until you press Start. The list button in the Browser's address bar switches it too."
        value={autoCollect ? 'on' : 'off'}
        options={AUTO_COLLECT_OPTIONS}
        onChange={(value) => setPreference('autoCollect', value === 'on')}
      />
    </section>
  )
}

function FolderSettings() {
  const libraryError = useMusic((state) => state.libraryError)
  const folders = useMusic((state) => state.library.folders)
  const missing = useMusic((state) => state.library.missing)
  const removeFolder = useMusic((state) => state.removeFolder)
  return (
    <section className="panel" aria-labelledby="settings-folders">
      <h2 id="settings-folders">Music folders</h2>
      <p className="muted">Every folder inside a music folder becomes a playlist. Removing a music folder only makes Kira Music forget it, your files stay where they are.</p>
      {libraryError !== null && <p className="message err" role="alert">{libraryError}</p>}
      <FolderList folders={folders} missing={missing} removeFolder={removeFolder} none="No music folder yet." />
      <AddFolderButton primary={false} />
    </section>
  )
}

/** "Add video folder": used on the settings page and on the empty Videos page. */
export function AddVideoFolderButton({ primary }: { primary: boolean }) {
  const addVideoFolder = useMusic((state) => state.addVideoFolder)
  return (
    <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-secondary'}`} onClick={() => void addVideoFolder()}>
      <FolderPlus className="i" aria-hidden />
      Add video folder
    </button>
  )
}

function VideoFolderSettings() {
  const folders = useMusic((state) => state.videoFolders)
  const removeVideoFolder = useMusic((state) => state.removeVideoFolder)
  return (
    <section className="panel" aria-labelledby="settings-video-folders">
      <h2 id="settings-video-folders">Video folders</h2>
      <p className="muted">The Videos page shows these folders. Their videos do not appear under All songs. Music videos you download go into a folder Downloads inside the first video folder; without one, into the playlist Music Videos.</p>
      <FolderList folders={folders} missing={[]} removeFolder={removeVideoFolder} none="No video folder yet." />
      <AddVideoFolderButton primary={false} />
    </section>
  )
}

/** The text and button the person sees for each step of an update. Used by the banner and the settings page. */
export function UpdateActions({ small }: { small: boolean }) {
  const update = useMusic((state) => state.update)
  const downloadUpdate = useMusic((state) => state.downloadUpdate)
  const installUpdate = useMusic((state) => state.installUpdate)
  const size = small ? 'btn-small' : ''
  if (update.kind === 'available') {
    return (
      <button type="button" className={`btn btn-primary ${size}`} onClick={() => void downloadUpdate()}>
        <Download className="i" aria-hidden />
        {update.problem === undefined ? 'Update' : 'Try again'}
      </button>
    )
  }
  if (update.kind === 'ready') {
    return (
      <button type="button" className={`btn btn-primary ${size}`} onClick={() => void installUpdate()}>
        <RotateCw className="i" aria-hidden />
        Restart now
      </button>
    )
  }
  return null
}

/** One plain sentence about where the update stands; empty when there is nothing to say. */
export function updateText(update: ReturnType<typeof useMusic.getState>['update']): string {
  switch (update.kind) {
    case 'checking': return 'Looking for updates.'
    case 'none': return 'You have the latest version.'
    case 'available': return `Version ${update.version} is available. Download and restart?`
    case 'downloading': return `Downloading version ${update.version}, ${update.percent} percent.`
    case 'ready': return `Version ${update.version} is ready. Restart to install it.`
    case 'error': return update.message
    default: return ''
  }
}

function UpdateSettings() {
  const update = useMusic((state) => state.update)
  const checkForUpdates = useMusic((state) => state.checkForUpdates)
  const autoUpdate = useMusic((state) => state.prefs.autoUpdate)
  const setPreference = useMusic((state) => state.setPreference)
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    window.brita.appVersion().then(setVersion).catch((error: unknown) => console.error('Could not read the version', error))
  }, [])
  const working = update.kind === 'checking' || update.kind === 'downloading' || update.kind === 'ready'
  const text = update.kind === 'error' ? '' : updateText(update)
  const problem = update.kind === 'error' ? update.message : update.kind === 'available' ? update.problem : undefined
  return (
    <section className="panel" aria-labelledby="settings-update">
      <h2 id="settings-update">Updates</h2>
      <p className="muted">{version === null ? 'Kira Music' : `Kira Music ${version}`}. It looks for a new version when it starts.</p>
      <ChoiceField
        id="setting-auto-update"
        label="Install updates automatically"
        hint="A new version found at start is downloaded and installed before Kira Music opens. The cross on that screen skips it."
        value={autoUpdate ? 'on' : 'off'}
        options={AUTO_UPDATE_OPTIONS}
        onChange={(value) => setPreference('autoUpdate', value === 'on')}
      />
      {text !== '' && <p className="update-text" role="status">{text}</p>}
      {problem !== undefined && <p className="message err" role="alert">{problem}</p>}
      {update.kind === 'downloading' && <progress className="update-progress" max={100} value={update.percent} aria-label="Download progress" />}
      <div className="folder-buttons">
        <UpdateActions small={false} />
        <button type="button" className="btn btn-secondary" onClick={() => void checkForUpdates()} disabled={working}>
          <RefreshCw className="i" aria-hidden />
          Check for updates
        </button>
      </div>
    </section>
  )
}

const THEME_LABELS: Record<ThemeName, string> = { classic: 'Kira Classic', pro: 'Kira Pro' }
const THEME_OPTIONS: Option[] = THEME_NAMES.map((name) => ({ value: name, label: THEME_LABELS[name] }))

function AppearanceSettings() {
  const theme = useMusic((state) => state.prefs.theme)
  const setPreference = useMusic((state) => state.setPreference)
  const choose = (value: string): void => {
    const name = THEME_NAMES.find((item) => item === value)
    if (name !== undefined) setPreference('theme', name)
  }
  return (
    <section className="panel" aria-labelledby="settings-appearance">
      <h2 id="settings-appearance">Appearance</h2>
      <ChoiceField
        id="setting-theme"
        label="Theme"
        hint="Changes every page and the mini player at once."
        value={theme}
        options={THEME_OPTIONS}
        onChange={choose}
      />
    </section>
  )
}

function DataSettings() {
  const [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    window.brita.dataFolder().then(setFolder).catch((error: unknown) => console.error('Could not read the data folder', error))
  }, [])
  return (
    <section className="panel" aria-labelledby="settings-data">
      <h2 id="settings-data">Your data</h2>
      <p className="muted">Kira Music keeps its own notes here: the list of your songs, these settings and the window position. Your music files are never copied or changed.</p>
      {folder !== null && <p className="data-path">{folder}</p>}
    </section>
  )
}

export function SettingsPage() {
  return (
    <div className="settings">
      <header className="view-head">
        <span className="head-cover"><SettingsIcon className="i" aria-hidden /></span>
        <div className="head-text">
          <h1>Settings</h1>
          <p className="muted">Changes are saved at once.</p>
        </div>
      </header>
      <div className="settings-body">
        <AppearanceSettings />
        <PlaybackSettings />
        <FolderSettings />
        <VideoFolderSettings />
        <BrowserSettings />
        <UpdateSettings />
        <DataSettings />
      </div>
    </div>
  )
}
