import { ClipboardPaste, Image, ListPlus, Play, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { CollectorAction, CollectorEntry, DownloadKind } from '../../shared/types'
import { collectorTotal, entryInfo } from './collectorText'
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

function Row({ entry, chosen, onChoose, run }: { entry: CollectorEntry; chosen: boolean; onChoose: (on: boolean) => void; run: (action: CollectorAction) => void }) {
  const name = entry.title ?? entry.link
  return (
    <li className={`transfer collect${chosen ? ' chosen' : ''}`}>
      <input type="checkbox" className="collect-check" checked={chosen} aria-label={`Choose ${name}`} onChange={(event) => onChoose(event.target.checked)} />
      <span className="collect-pic">
        {entry.picture === null ? <Image className="i" aria-hidden /> : <img src={entry.picture} alt="" />}
      </span>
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
  const choose = (link: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(link)
    else next.delete(link)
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
        ? <p className="muted transfer-empty">No links yet. Copy YouTube links and press “Paste links”, or switch on Auto collect (the list button in the Browser’s address bar): every video you open there lands here.</p>
        : <ul className="transfer-list">{entries.map((entry) => <Row key={entry.link} entry={entry} chosen={picked.has(entry.link)} onChoose={(on) => choose(entry.link, on)} run={run} />)}</ul>}
    </div>
  )
}
