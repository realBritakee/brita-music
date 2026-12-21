import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  CircleCheck, Download, FolderMinus, FolderOpen, FolderPlus, Globe, Info, Play, RefreshCw, RotateCcw, RotateCw, Search,
  SlidersHorizontal, type LucideIcon,
} from 'lucide-react'
import { startPageFrom } from '../../shared/address'
import { DOWNLOADS_AT_ONCE_CHOICES, RESTART_CHOICES, THEME_NAMES } from '../../shared/choices'
import type { AdblockState, RepeatAtStart, ShuffleAtStart, ThemeName } from '../../shared/types'
import { folderLabels } from './queue'
import { searchSettings, sectionById, SECTIONS, type SectionId, type SettingEntry } from './settingsSections'
import { useFfmpeg } from './SongStrips'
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

/**
 * One setting in a card: its name and one line, and the control. Kira Classic puts the name above the control and
 * the line under it; Kira Pro puts name and line on the left and the control on the right (DESIGN.md).
 */
function SettingRow({ id, name, line, children, extra }: { id: string; name: string; line: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="set-row" data-setting={id}>
      <label className="set-name" htmlFor={id}>{name}</label>
      <p className="set-line">{line}</p>
      <div className="set-control">{children}</div>
      {extra !== undefined && <div className="set-extra">{extra}</div>}
    </div>
  )
}

/** A list of choices in a setting row. */
function ChoiceRow({ id, name, line, value, options, onChange, extra }: {
  id: string
  name: string
  line: string
  value: string
  options: Option[]
  onChange: (value: string) => void
  extra?: ReactNode
}) {
  return (
    <SettingRow id={id} name={name} line={line} extra={extra}>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </SettingRow>
  )
}

/** An on/off setting: a switch instead of a list of two (Chris 2026-12-20). */
function SwitchRow({ id, name, line, on, onChange, extra }: {
  id: string
  name: string
  line: string
  on: boolean
  onChange: (on: boolean) => void
  extra?: ReactNode
}) {
  return (
    <SettingRow id={id} name={name} line={line} extra={extra}>
      <input id={id} type="checkbox" role="switch" className="switch" checked={on} onChange={(event) => onChange(event.target.checked)} />
    </SettingRow>
  )
}

/** A small heading above a card of rows. */
function Group({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section className="set-group" id={id} aria-label={title}>
      <h3 className="set-group-title">{title}</h3>
      <div className="set-card">{children}</div>
    </section>
  )
}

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
const THEME_LABELS: Record<ThemeName, string> = { classic: 'Kira Classic', pro: 'Kira Pro' }
const THEME_OPTIONS: Option[] = THEME_NAMES.map((name) => ({ value: name, label: THEME_LABELS[name] }))

function GeneralSection() {
  const prefs = useMusic((state) => state.prefs)
  const setPreference = useMusic((state) => state.setPreference)
  const choose = (value: string): void => {
    const name = THEME_NAMES.find((item) => item === value)
    if (name !== undefined) setPreference('theme', name)
  }
  return (
    <>
      <Group title="Appearance">
        <ChoiceRow id="setting-theme" name="Theme" line="Changes every page and the mini player at once." value={prefs.theme} options={THEME_OPTIONS} onChange={choose} />
      </Group>
      <Group title="Window">
        <SwitchRow
          id="setting-close"
          name="Keep playing in the tray when I close the window"
          line="Off: closing quits Kira Music. On: the music keeps playing and an icon near the clock opens the window again. Windows may hide the icon under the small arrow."
          on={prefs.closeToTray}
          onChange={(on) => setPreference('closeToTray', on)}
        />
      </Group>
    </>
  )
}

/** Offers ffmpeg while it is missing: without it only songs with a loudness tag are turned down. */
function LoudnessStatus() {
  const ffmpeg = useFfmpeg()
  if (ffmpeg.kind === 'ready') return null
  const working = ffmpeg.kind === 'working'
  const text = working ? 'Getting ffmpeg, this takes a moment.'
    : ffmpeg.kind === 'error' ? ffmpeg.message
      : 'To measure songs without a loudness tag, Kira Music needs ffmpeg (about 200 MB). It is fetched once from its official page.'
  const get = (): void => {
    window.brita.getFfmpeg().catch((error: unknown) => console.error('Getting ffmpeg failed', error))
  }
  return (
    <>
      <p className={ffmpeg.kind === 'error' ? 'message err loudness-text' : 'update-text loudness-text'} role="status">{text}</p>
      <button type="button" className="btn btn-secondary loudness-get" onClick={get} disabled={working}>
        <Download className="i" aria-hidden />
        Get ffmpeg
      </button>
    </>
  )
}

function PlayerSection() {
  const prefs = useMusic((state) => state.prefs)
  const setPreference = useMusic((state) => state.setPreference)
  return (
    <>
      <Group title="Starting">
        <SwitchRow id="setting-start" name="Play the last song when Kira Music starts" line="It always loads the song you listened to last. Off: it waits until you press play." on={prefs.startPlaying} onChange={(on) => setPreference('startPlaying', on)} />
        <ChoiceRow id="setting-shuffle" name="Shuffle at start" line="“Like last time” keeps what you used when you closed the app." value={prefs.shuffleAtStart} options={SHUFFLE_OPTIONS} onChange={(value) => setPreference('shuffleAtStart', value as ShuffleAtStart)} />
        <ChoiceRow id="setting-repeat" name="Repeat at start" line="“Like last time” keeps what you used when you closed the app." value={prefs.repeatAtStart} options={REPEAT_OPTIONS} onChange={(value) => setPreference('repeatAtStart', value as RepeatAtStart)} />
      </Group>
      <Group title="Sound">
        <SwitchRow id="setting-loudness" name="Equal loudness" line="Loud songs are turned down to a common level; quiet ones stay as they are. Your files are not changed." on={prefs.equalLoudness} onChange={(on) => setPreference('equalLoudness', on)} extra={prefs.equalLoudness ? <LoudnessStatus /> : undefined} />
      </Group>
      <Group title="Buttons">
        <ChoiceRow id="setting-restart" name="The previous button restarts a song after" line="Before that time it goes back one song." value={String(prefs.restartAfter)} options={RESTART_OPTIONS} onChange={(value) => setPreference('restartAfter', Number(value))} />
      </Group>
    </>
  )
}

function LibrarySection() {
  const libraryError = useMusic((state) => state.libraryError)
  const folders = useMusic((state) => state.library.folders)
  const missing = useMusic((state) => state.library.missing)
  const removeFolder = useMusic((state) => state.removeFolder)
  const videoFolders = useMusic((state) => state.videoFolders)
  const removeVideoFolder = useMusic((state) => state.removeVideoFolder)
  return (
    <>
      <Group id="setting-music-folders" title="Music folders">
        <div className="set-block">
          <p className="set-line">Every folder inside a music folder becomes a playlist. Removing a music folder only makes Kira Music forget it, your files stay where they are.</p>
          {libraryError !== null && <p className="message err" role="alert">{libraryError}</p>}
          <FolderList folders={folders} missing={missing} removeFolder={removeFolder} none="No music folder yet." />
          <div><AddFolderButton primary={false} /></div>
        </div>
      </Group>
      <Group id="setting-video-folders" title="Video folders">
        <div className="set-block">
          <p className="set-line">The Videos page shows these folders. Their videos do not appear under All songs. Music videos you download go into a folder Downloads inside the first video folder; without one, into the playlist Music Videos.</p>
          <FolderList folders={videoFolders} missing={[]} removeFolder={removeVideoFolder} none="No video folder yet." />
          <div><AddVideoFolderButton primary={false} /></div>
        </div>
      </Group>
    </>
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

const AT_ONCE_OPTIONS: Option[] = DOWNLOADS_AT_ONCE_CHOICES.map((count) => ({ value: String(count), label: String(count) }))

function DownloadsSection() {
  const atOnce = useMusic((state) => state.prefs.downloadsAtOnce)
  const message = useMusic((state) => state.prefs.downloadMessage)
  const setPreference = useMusic((state) => state.setPreference)
  return (
    <Group title="Queue">
      <ChoiceRow id="setting-at-once" name="Downloads at the same time" line="The others wait on the Downloads page until one is done." value={String(atOnce)} options={AT_ONCE_OPTIONS} onChange={(value) => setPreference('downloadsAtOnce', Number(value))} />
      <SwitchRow id="setting-download-message" name="Tell me when downloads are done" line="One Windows message when the whole queue has finished. A click on it opens the Downloads page." on={message} onChange={(on) => setPreference('downloadMessage', on)} />
    </Group>
  )
}


/** One plain sentence about the ad blocker; empty when there is nothing to say. */
function adblockText(state: AdblockState): string {
  if (!state.enabled) return ''
  if (state.working) return 'Getting uBlock Origin ready.'
  return state.blocking ? `uBlock Origin ${state.version} is on.` : ''
}

/** The address a new tab opens. It is saved when the field is left or Enter is pressed. */
function StartPageRow() {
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

  const problem = wrong ? <p className="field-error" role="alert">That is not a web address.</p> : undefined
  return (
    <SettingRow id="setting-home-page" name="Start page" line="A new tab opens this page. Leave it empty for YouTube." extra={problem}>
      <form onSubmit={(event) => { event.preventDefault(); save() }}>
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
      </form>
    </SettingRow>
  )
}

/** What the ad blocker is doing, and "Try again" after a problem; shown under its row. */
function AdblockStatus() {
  const [state, setState] = useState<AdblockState | null>(null)
  useEffect(() => {
    const stop = window.brita.onAdblock(setState)
    window.brita.adblockState().then(setState).catch((error: unknown) => console.error('Could not read the ad blocker state', error))
    return stop
  }, [])
  const text = state === null ? '' : adblockText(state)
  const problem = state !== null && state.enabled && !state.working ? state.problem : null
  if (text === '' && problem === null) return null
  return (
    <>
      {text !== '' && <p className="update-text adblock-text" role="status">{text}</p>}
      {problem !== null && <p className="message err adblock-problem" role="alert">{problem}</p>}
      {problem !== null && (
        <button type="button" className="btn btn-secondary adblock-retry" onClick={() => void window.brita.retryAdblock()}>
          <RefreshCw className="i" aria-hidden />
          Try again
        </button>
      )}
    </>
  )
}

function BrowserSection() {
  const adBlock = useMusic((state) => state.prefs.adBlock)
  const setPreference = useMusic((state) => state.setPreference)
  return (
    <>
      <Group title="Pages">
        <StartPageRow />
        <SwitchRow
          id="setting-adblock"
          name="Block ads and trackers"
          line="Done by uBlock Origin. Reload the page in the Browser to see a change. Some pages may not work with blocking on."
          on={adBlock}
          onChange={(on) => setPreference('adBlock', on)}
          extra={<AdblockStatus />}
        />
      </Group>
    </>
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


/** "Check for updates" with what the check found, the download's progress and the Update or Restart button. */
function CheckRow() {
  const update = useMusic((state) => state.update)
  const checkForUpdates = useMusic((state) => state.checkForUpdates)
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    window.brita.appVersion().then(setVersion).catch((error: unknown) => console.error('Could not read the version', error))
  }, [])
  const working = update.kind === 'checking' || update.kind === 'downloading' || update.kind === 'ready'
  const text = update.kind === 'error' ? '' : updateText(update)
  const problem = update.kind === 'error' ? update.message : update.kind === 'available' ? update.problem : undefined
  const status = (
    <>
      {text !== '' && <p className="update-text" role="status">{text}</p>}
      {problem !== undefined && <p className="message err" role="alert">{problem}</p>}
      {update.kind === 'downloading' && <progress className="update-progress" max={100} value={update.percent} aria-label="Download progress" />}
    </>
  )
  return (
    <SettingRow
      id="setting-check-updates"
      name="Check for updates"
      line={`You have Kira Music${version === null ? '' : ` ${version}`}. It also looks for a new version when it starts.`}
      extra={status}
    >
      <div className="set-buttons">
        <UpdateActions small={false} />
        <button id="setting-check-updates" type="button" className="btn btn-secondary" onClick={() => void checkForUpdates()} disabled={working}>
          <RefreshCw className="i" aria-hidden />
          Check for updates
        </button>
      </div>
    </SettingRow>
  )
}

function UpdatesSection() {
  const autoUpdate = useMusic((state) => state.prefs.autoUpdate)
  const setPreference = useMusic((state) => state.setPreference)
  return (
    <Group title="New versions">
      <SwitchRow
        id="setting-auto-update"
        name="Install updates automatically"
        line="A new version found at start is downloaded and installed before Kira Music opens. The cross on that screen skips it. Off: Kira Music asks first."
        on={autoUpdate}
        onChange={(on) => setPreference('autoUpdate', on)}
      />
      <CheckRow />
    </Group>
  )
}

function AboutSection() {
  const [version, setVersion] = useState<string | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    window.brita.appVersion().then(setVersion).catch((error: unknown) => console.error('Could not read the version', error))
    window.brita.dataFolder().then(setFolder).catch((error: unknown) => console.error('Could not read the data folder', error))
  }, [])
  return (
    <>
      <Group title="Kira Music">
        <SettingRow id="setting-version" name="Version" line="The version of Kira Music on this PC.">
          <output id="setting-version" className="set-value">{version ?? ''}</output>
        </SettingRow>
      </Group>
      <Group id="setting-data-folder" title="Your data">
        <div className="set-block">
          <p className="set-line">Kira Music keeps its own notes here: the list of your songs, these settings and the window position. Your music files are never copied or changed.</p>
          {folder !== null && <p className="data-path">{folder}</p>}
        </div>
      </Group>
    </>
  )
}

const SECTION_ICONS: Record<SectionId, LucideIcon> = {
  general: SlidersHorizontal, library: FolderOpen, player: Play, downloads: Download, browser: Globe, updates: RefreshCw, about: Info,
}

function SectionBody({ id }: { id: SectionId }) {
  switch (id) {
    case 'general': return <GeneralSection />
    case 'library': return <LibrarySection />
    case 'player': return <PlayerSection />
    case 'downloads': return <DownloadsSection />
    case 'browser': return <BrowserSection />
    case 'updates': return <UpdatesSection />
    case 'about': return <AboutSection />
  }
}

/** "Restore defaults" of a section: asks once, then sets only that section's choices back. */
function RestoreButton({ id }: { id: SectionId }) {
  const restoreDefaults = useMusic((state) => state.restoreDefaults)
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [id])
  const keys = sectionById(id).restores
  if (keys.length === 0) return null
  if (!asking) {
    return (
      <button type="button" className="btn btn-secondary set-restore" onClick={() => setAsking(true)}>
        <RotateCcw className="i" aria-hidden />
        Restore defaults
      </button>
    )
  }
  return (
    <div className="set-restore-ask" role="group" aria-label="Restore defaults">
      <p className="set-line">Set the choices of {sectionById(id).title} back to how Kira Music came?</p>
      <div className="folder-buttons">
        <button type="button" className="btn btn-primary btn-small" onClick={() => { setAsking(false); restoreDefaults(keys) }}>Restore</button>
        <button type="button" className="btn btn-secondary btn-small" onClick={() => setAsking(false)}>Keep</button>
      </div>
    </div>
  )
}

/** Shows a found setting: scrolls to it, focuses its control and marks it for a moment. */
function revealSetting(id: string): void {
  const target = document.getElementById(id)
  if (target === null) return
  const row = target.closest('.set-row, .set-group') ?? target
  row.scrollIntoView({ block: 'center' })
  const focusable = target.matches('select, input, button') ? target : target.querySelector<HTMLElement>('select, input, button')
  if (focusable instanceof HTMLElement) focusable.focus({ preventScroll: true })
  row.classList.add('found')
  window.setTimeout(() => row.classList.remove('found'), 1600)
}

function SearchResults({ results, onPick }: { results: SettingEntry[]; onPick: (entry: SettingEntry) => void }) {
  if (results.length === 0) return <p className="set-none" role="status">Nothing found</p>
  return (
    <ul className="set-results" aria-label="Found settings">
      {results.map((entry) => (
        <li key={entry.id}>
          <button type="button" className="set-result" onClick={() => onPick(entry)}>
            <span className="set-result-name">{entry.name}</span>
            <span className="set-result-section">{sectionById(entry.section).title}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function SectionList({ shown, onShow }: { shown: SectionId; onShow: (id: SectionId) => void }) {
  return (
    <nav className="set-nav" aria-label="Settings sections">
      {SECTIONS.map((section) => {
        const Icon = SECTION_ICONS[section.id]
        return (
          <button
            key={section.id}
            type="button"
            className={`set-nav-item${section.id === 'about' ? ' last' : ''}${section.id === shown ? ' on' : ''}`}
            aria-current={section.id === shown ? 'page' : undefined}
            onClick={() => onShow(section.id)}
          >
            <Icon className="i" aria-hidden />
            {section.title}
          </button>
        )
      })}
    </nav>
  )
}

/** "/" jumps to the settings search, unless the person is typing. */
function useSlashKey(box: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
      event.preventDefault()
      box.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [box])
}

/** The section shown last stays chosen while the app runs. */
let lastSection: SectionId = 'general'

export function SettingsPage() {
  const [shown, setShown] = useState<SectionId>(lastSection)
  const [query, setQuery] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useSlashKey(box)
  const show = (id: SectionId): void => {
    lastSection = id
    setShown(id)
  }
  const pick = (entry: SettingEntry): void => {
    show(entry.section)
    setQuery('')
    window.setTimeout(() => revealSetting(entry.id), 0)
  }
  const section = sectionById(shown)
  const searching = query.trim() !== ''

  return (
    <div className="settings">
      <aside className="set-side">
        <h1 className="set-title">Settings</h1>
        <div className="search-box set-search">
          <Search className="i" aria-hidden />
          <input
            ref={box}
            type="search"
            value={query}
            placeholder="Search settings"
            aria-label="Search settings"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }}
          />
          <kbd className="key-hint" aria-hidden>/</kbd>
        </div>
        {searching ? <SearchResults results={searchSettings(query)} onPick={pick} /> : <SectionList shown={shown} onShow={show} />}
        <p className="set-saved"><CircleCheck className="i" aria-hidden />Changes are saved automatically</p>
      </aside>
      <div className="set-main" aria-labelledby="settings-section">
        <header className="set-head">
          <div className="set-head-text">
            <h2 id="settings-section">{section.title}</h2>
            <p className="muted">{section.line}</p>
          </div>
          <RestoreButton id={shown} />
        </header>
        <SectionBody id={shown} />
      </div>
    </div>
  )
}
