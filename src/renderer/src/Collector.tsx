import { ClipboardPaste, Image, ListMusic, ListPlus, Play, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CollectorAction, CollectorEntry, DownloadKind } from '../../shared/types'
import { collectorBlocks, collectorTotal, entryInfo, groupInfo, isPlaylistEntry } from './collectorText'
import { useMainState } from './useMainState'

const NONE: CollectorEntry[] = []
const readList = () => window.brita.collectorList()
const followList = (listener: (entries: CollectorEntry[]) => void) => window.brita.onCollector(listener)

/** Song or video for one entry (or for the chosen ones): two small buttons, the chosen one pressed. */
function KindSwitch({ kind, label, onPick }: { kind: DownloadKind | null; label: string; onPick: (kind: DownloadKind) => void }) {
  return (
    <div className="kind-switch" role="group" aria-label={label}>
      <button type="button" className={kind === 'audio' ? 'on' : ''} aria-pressed={kind === 'audio'} onClick={() => onPick('audio')}>Song</button>
      <button type="button" className={kind === 'video' ? 'on' : ''} aria-pressed={kind === 'video'} onClick={() => onPick('video')}>Video</button>
    </div>
  )
}

/** The small picture of a single link; a playlist that is not listed yet shows a list sign. */
function Picture({ entry }: { entry: CollectorEntry }) {
  if (entry.picture !== null) return <span className="collect-pic"><img src={entry.picture} alt="" /></span>
  return <span className="collect-pic">{isPlaylistEntry(entry) ? <ListMusic className="i" aria-hidden /> : <Image className="i" aria-hidden />}</span>
}

function Row({ entry, chosen, onChoose, run }: { entry: CollectorEntry; chosen: boolean; onChoose: (on: boolean) => void; run: (action: CollectorAction) => void }) {
  const name = entry.title ?? entry.link
  const inList = entry.list !== undefined
  return (
    <li className={`transfer collect${inList ? ' in-list' : ''}${chosen ? ' chosen' : ''}`}>
      <input type="checkbox" className="collect-check" checked={chosen} aria-label={`Choose ${name}`} onChange={(event) => onChoose(event.target.checked)} />
      {inList ? <span className="collect-place">{entry.list?.position}</span> : <Picture entry={entry} />}
      <div className="transfer-text">
        <span className="transfer-name" title={`${name}\n${entry.link}`}>{name}</span>
        <span className={`transfer-info${entry.state === 'problem' ? ' warn' : ''}`}>{entryInfo(entry)}</span>
      </div>
      <KindSwitch kind={entry.kind} label={`Save ${name} as`} onPick={(kind) => run({ type: 'kind', links: [entry.link], kind })} />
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

/** A playlist: its header (picture of the first song, title, count, choose all or none, song or video, remove) and its songs in order. */
function Group({ title, total, entries, picked, choose, run }: GroupProps) {
  const links = entries.map((entry) => entry.link)
  const chosen = links.filter((link) => picked.has(link)).length
  const kinds = new Set(entries.map((entry) => entry.kind))
  const kind = kinds.size === 1 ? [...kinds][0] : null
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
        <KindSwitch kind={kind} label={`Save the songs of ${title} as`} onPick={(next) => run({ type: 'kind', links, kind: next })} />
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

/**
 * The link collector: links wait here (from "Paste links", the Collect button of the Browser or copied links) with
 * title, length and picture, until "Start all" or "Start selected" puts them into the Downloads queue.
 */
export function CollectorPage() {
  const entries = useMainState(NONE, readList, followList, 'the link collector')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState<string | null>(null)
  // Chosen links that have left the list (started or removed) do not count any more.
  const chosen = entries.filter((entry) => picked.has(entry.link)).map((entry) => entry.link)
  const all = entries.map((entry) => entry.link)
  const scope = chosen.length > 0 ? chosen : all
  const scopeKinds = new Set(entries.filter((entry) => scope.includes(entry.link)).map((entry) => entry.kind))
  const sharedKind = scopeKinds.size === 1 ? [...scopeKinds][0] : null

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
          <KindSwitch kind={sharedKind} label={chosen.length > 0 ? 'Save chosen as' : 'Save all as'} onPick={(kind) => run({ type: 'kind', links: scope, kind })} />
          <span className="collect-gap" />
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
      {entries.length === 0
        ? <p className="muted transfer-empty">No links yet. Copy YouTube video or playlist links and press “Paste links”, or switch on Auto collect (the list button in the Browser’s address bar): every video or playlist you open there lands here. A playlist’s songs are saved into a folder of its name, which is then a playlist here.</p>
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
