import { ClipboardPaste, FolderInput, Image, ListMusic, ListPlus, Pencil, Play, Trash2, WandSparkles, X } from 'lucide-react'
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { ownFolderName } from '../../shared/folderName'
import type { CollectorAction, CollectorEntry, DownloadFormat } from '../../shared/types'
import { collectorBlocks, collectorTotal, entryInfo, groupInfo, isPlaylistEntry, sharedFolder } from './collectorText'
import { FormatSelect } from './FormatSelect'
import { useMainState } from './useMainState'

const NONE: CollectorEntry[] = []
const readList = () => window.brita.collectorList()
const followList = (listener: (entries: CollectorEntry[]) => void) => window.brita.onCollector(listener)

/** The one format the entries share, or null when they differ. */
function sharedFormat(entries: CollectorEntry[]): DownloadFormat | null {
  const formats = new Set(entries.map((entry) => entry.format))
  return formats.size === 1 ? [...formats][0] : null
}

/** The small picture of a single link; a playlist that is not listed yet shows a list sign. */
function Picture({ entry }: { entry: CollectorEntry }) {
  if (entry.picture !== null) return <span className="collect-pic"><img src={entry.picture} alt="" /></span>
  return <span className="collect-pic">{isPlaylistEntry(entry) ? <ListMusic className="i" aria-hidden /> : <Image className="i" aria-hidden />}</span>
}

/** An entry's name as a field. Enter or leaving the field keeps the new name; Escape keeps the old one. */
function NameField({ title, onDone }: { title: string; onDone: (name: string | null) => void }) {
  const [name, setName] = useState(title)
  const finished = useRef(false)
  const finish = (keep: boolean) => {
    if (finished.current) return
    finished.current = true
    onDone(keep ? name : null)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    finish(event.key === 'Enter')
  }
  return (
    <input
      className="collect-name"
      type="text"
      aria-label={`New name for ${title}`}
      value={name}
      maxLength={150}
      spellCheck={false}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setName(event.target.value)}
      onKeyDown={onKey}
      onBlur={() => finish(true)}
    />
  )
}

function Row({ entry, chosen, onChoose, run }: { entry: CollectorEntry; chosen: boolean; onChoose: (on: boolean) => void; run: (action: CollectorAction) => void }) {
  const name = entry.file === undefined ? entry.title ?? entry.link : `${entry.title ?? entry.file.kind}.${entry.file.ext}`
  const inList = entry.list !== undefined
  const [renaming, setRenaming] = useState(false)
  // A name that is still being read, or a playlist that makes way for its songs, cannot be renamed.
  const canRename = entry.title !== null && !isPlaylistEntry(entry)
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'F2' || !canRename) return
    event.preventDefault()
    setRenaming(true)
  }
  const renamed = (title: string | null) => {
    setRenaming(false)
    if (title !== null) run({ type: 'rename', links: [entry.link], name: title })
  }
  return (
    <li className={`transfer collect${inList ? ' in-list' : ''}${chosen ? ' chosen' : ''}`} onKeyDown={onKey}>
      <input type="checkbox" className="collect-check" checked={chosen} aria-label={`Choose ${name}`} onChange={(event) => onChoose(event.target.checked)} />
      {inList ? <span className="collect-place">{entry.list?.position}</span> : <Picture entry={entry} />}
      <div className="transfer-text">
        {renaming
          ? <NameField title={entry.title ?? ''} onDone={renamed} />
          : <span className="transfer-name" title={`${name}\n${entry.link}`}>{name}</span>}
        <span className={`transfer-info${entry.state === 'problem' ? ' warn' : ''}`}>{entryInfo(entry)}</span>
      </div>
      {entry.file === undefined
        ? <FormatSelect value={entry.format} label={`Save ${name} as`} onPick={(format) => run({ type: 'format', links: [entry.link], format })} />
        : <span className="collect-fixed" title={entry.file.stream === undefined ? 'A found file is saved as it is.' : 'A stream in pieces is saved as one MP4.'}>{entry.file.ext.toUpperCase()}</span>}
      <button type="button" className="icon-btn collect-rename" aria-label={`Rename ${name}`} title="Rename (F2)" disabled={!canRename} onClick={() => setRenaming(true)}>
        <Pencil className="i" aria-hidden />
      </button>
      <button type="button" className="icon-btn collect-remove" aria-label={`Remove ${name}`} title="Remove" onClick={() => run({ type: 'remove', links: [entry.link] })}>
        <X className="i" aria-hidden />
      </button>
    </li>
  )
}

/** Chooses all songs of a playlist or none; half-filled while only some are chosen. */
function GroupCheck({ label, all, some, onChange }: { label: string; all: boolean; some: boolean; onChange: (on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = some && !all
  }, [all, some])
  return <input ref={box} type="checkbox" className="collect-check collect-group-check" checked={all} aria-label={label} onChange={(event) => onChange(event.target.checked)} />
}

interface GroupProps {
  title: string
  total: number
  entries: CollectorEntry[]
  picked: Set<string>
  choose: (links: string[], on: boolean) => void
  run: (action: CollectorAction) => void
}

/** A playlist: its header (picture of the first song, title, count, choose all or none, format, remove) and its songs in order. */
function Group({ title, total, entries, picked, choose, run }: GroupProps) {
  const links = entries.map((entry) => entry.link)
  const chosen = links.filter((link) => picked.has(link)).length
  const picture = entries.find((entry) => entry.picture !== null)?.picture ?? null
  return (
    <li className="collect-group">
      <div className={`transfer collect-group-head${chosen > 0 ? ' chosen' : ''}`}>
        <GroupCheck label={`Choose all songs of ${title}`} all={chosen === links.length} some={chosen > 0} onChange={(on) => choose(links, on)} />
        <span className="collect-pic">{picture === null ? <ListMusic className="i" aria-hidden /> : <img src={picture} alt="" />}</span>
        <div className="transfer-text">
          <span className="transfer-name collect-group-name" title={title}>{title}</span>
          <span className="transfer-info">{groupInfo(entries, total)}</span>
        </div>
        <FormatSelect value={sharedFormat(entries)} label={`Save the songs of ${title} as`} onPick={(format) => run({ type: 'format', links, format })} />
        <button type="button" className="icon-btn collect-remove collect-group-remove" aria-label={`Remove the playlist ${title}`} title="Remove the playlist" onClick={() => run({ type: 'remove', links })}>
          <X className="i" aria-hidden />
        </button>
      </div>
      <ol className="collect-songs">
        {entries.map((entry) => <Row key={entry.link} entry={entry} chosen={picked.has(entry.link)} onChoose={(on) => choose([entry.link], on)} run={run} />)}
      </ol>
    </li>
  )
}

interface FolderFormProps {
  /** How many entries get the folder, and whether they are the chosen ones or all. */
  count: number
  chosen: boolean
  /** The folder they share now, '' for none. */
  start: string
  onSet: (name: string) => void
  onClose: () => void
}

/** Who the folder form speaks of: the chosen links or all of them. */
function folderWhom(count: number, chosen: boolean): string {
  if (chosen) return count === 1 ? 'The chosen link is' : `The ${count} chosen links are`
  return count === 1 ? 'The link is' : `All ${count} links are`
}

/** "Save into folder…": the name of a folder of their own for the chosen entries (or all); empty takes it off. */
function FolderForm({ count, chosen, start, onSet, onClose }: FolderFormProps) {
  const [name, setName] = useState(start)
  const wrong = name.trim() !== '' && ownFolderName(name) === null
  const whom = folderWhom(count, chosen)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (wrong) return
    onSet(name)
    onClose()
  }
  return (
    <form className="collect-folder" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
      <div className="field">
        <label htmlFor="collect-folder-name">Folder name</label>
        <input id="collect-folder-name" type="text" autoFocus autoComplete="off" spellCheck={false} maxLength={100} value={name} aria-invalid={wrong} aria-describedby="collect-folder-note" onChange={(event) => setName(event.target.value)} />
      </div>
      {wrong
        ? <p id="collect-folder-note" className="field-error" role="alert">Windows does not allow that name. Try another one.</p>
        : <p id="collect-folder-note" className="muted collect-folder-note">{whom} saved into this folder when started: videos in Downloads of your first video folder, songs in your first music folder (as a playlist). Leave it empty to use the usual folders.</p>}
      <div className="folder-buttons">
        <button type="submit" className="btn btn-primary btn-small" disabled={wrong}>Set folder</button>
        <button type="button" className="btn btn-secondary btn-small" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

/**
 * The link collector: links wait here (from "Paste links", the Collect button of the Browser or copied links) with
 * title, length and picture, until "Start all" or "Start selected" puts them into the Downloads queue.
 */
export function CollectorPage() {
  const entries = useMainState(NONE, readList, followList, 'the link collector')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState<string | null>(null)
  const [folderOpen, setFolderOpen] = useState(false)
  // Chosen links that have left the list (started or removed) do not count any more.
  const chosen = entries.filter((entry) => picked.has(entry.link)).map((entry) => entry.link)
  const all = entries.map((entry) => entry.link)
  const scope = chosen.length > 0 ? chosen : all
  const scopeFormat = sharedFormat(entries.filter((entry) => scope.includes(entry.link)))

  const run = (action: CollectorAction) => {
    window.brita.collect(action)
      .then(setMessage)
      .catch((error: unknown) => console.error('The link collector could not do that', error))
  }
  const choose = (links: string[], on: boolean) => {
    const next = new Set(picked)
    for (const link of links) {
      if (on) next.add(link)
      else next.delete(link)
    }
    setPicked(next)
  }

  return (
    <div className="transfers collector">
      <header className="view-head">
        <span className="head-cover"><ListPlus className="i" aria-hidden /></span>
        <div className="head-text">
          <h1>Link collector</h1>
          <p className="muted collect-total">{collectorTotal(entries)}</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-secondary collect-paste" onClick={() => run({ type: 'paste' })}>
            <ClipboardPaste className="i" aria-hidden />
            Paste links
          </button>
          <button type="button" className="btn btn-primary collect-start-all" disabled={entries.length === 0} onClick={() => run({ type: 'start', links: all })}>
            <Play className="i" aria-hidden />
            Start all
          </button>
        </div>
      </header>
      {message !== null && <p className="message warn" role="alert">{message}</p>}
      {entries.length > 0 && (
        <div className="collect-tools">
          <label className="collect-all">
            <input type="checkbox" checked={chosen.length === entries.length} onChange={(event) => setPicked(new Set(event.target.checked ? all : []))} />
            {chosen.length === 0 ? 'Choose all' : `${chosen.length} chosen`}
          </label>
          <span className="collect-label">{chosen.length > 0 ? 'Save chosen as' : 'Save all as'}</span>
          <FormatSelect value={scopeFormat} label={chosen.length > 0 ? 'Save chosen as' : 'Save all as'} onPick={(format) => run({ type: 'format', links: scope, format })} />
          <span className="collect-gap" />
          <button type="button" className="btn btn-secondary collect-tidy" title="Turns release names of series and films into “Title S01E05” or “Title (2024)”. Episodes go into a folder for their season." onClick={() => run({ type: 'tidy', links: scope })}>
            <WandSparkles className="i" aria-hidden />
            Fix names
          </button>
          <button type="button" className="btn btn-secondary collect-folder-open" aria-expanded={folderOpen} onClick={() => setFolderOpen(!folderOpen)}>
            <FolderInput className="i" aria-hidden />
            Save into folder…
          </button>
          <button type="button" className="btn btn-secondary collect-start-chosen" disabled={chosen.length === 0} onClick={() => run({ type: 'start', links: chosen })}>
            <Play className="i" aria-hidden />
            Start selected
          </button>
          <button type="button" className="btn btn-secondary collect-remove-chosen" disabled={chosen.length === 0} onClick={() => run({ type: 'remove', links: chosen })}>
            <Trash2 className="i" aria-hidden />
            Remove
          </button>
        </div>
      )}
      {entries.length > 0 && folderOpen && (
        <FolderForm
          count={scope.length}
          chosen={chosen.length > 0}
          start={sharedFolder(entries.filter((entry) => scope.includes(entry.link))) ?? ''}
          onSet={(name) => run({ type: 'folder', links: scope, name })}
          onClose={() => setFolderOpen(false)}
        />
      )}
      {entries.length === 0
        ? <p className="muted transfer-empty">No links yet. Copy YouTube video or playlist links and press “Paste links”, or switch on Auto collect (the list button in the Browser’s address bar): every video or playlist you open there lands here. Video and audio files found on other sites come here from the download menu (“Add to collector”). A playlist’s songs are saved into a folder of its name, which is then a playlist here.</p>
        : (
          <ul className="transfer-list">
            {collectorBlocks(entries).map((block) => (block.type === 'single'
              ? <Row key={block.entry.link} entry={block.entry} chosen={picked.has(block.entry.link)} onChoose={(on) => choose([block.entry.link], on)} run={run} />
              : <Group key={`list-${block.id}-${block.entries[0].link}`} title={block.title} total={block.total} entries={block.entries} picked={picked} choose={choose} run={run} />))}
          </ul>
        )}
    </div>
  )
}
