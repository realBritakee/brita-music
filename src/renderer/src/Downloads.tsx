import { Download, FolderOpen, RotateCcw, X } from 'lucide-react'
import { useState } from 'react'
import type { DownloadItem } from '../../shared/types'
import { itemText, percentOfItem, totals, totalText } from './downloadsText'
import { useMainState } from './useMainState'

const NONE: DownloadItem[] = []
const readList = () => window.brita.downloadsList()
const followList = (listener: (items: DownloadItem[]) => void) => window.brita.onDownloads(listener)

function Bar({ percent, label }: { percent: number | null; label: string }) {
  return (
    <div className="dl-bar transfer-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
      <div className="dl-bar-fill" style={{ width: `${percent ?? 0}%` }} />
    </div>
  )
}

function Entry({ item, onShown, onAgain }: { item: DownloadItem; onShown: (found: boolean) => void; onAgain: (message: string | null) => void }) {
  const active = item.status === 'waiting' || item.status === 'downloading'
  const show = () => {
    window.brita.showDownload(item.id)
      .then(onShown)
      .catch((error: unknown) => console.error('Could not open the folder', error))
  }
  const again = () => {
    window.brita.redownload({ type: 'download', id: item.id })
      .then(onAgain)
      .catch((error: unknown) => console.error('Could not download it again', error))
  }
  return (
    <li className="transfer">
      <div className="transfer-text">
        <span className="transfer-name" title={item.name}>{item.name}</span>
        <span className={`transfer-info${item.status === 'failed' ? ' warn' : ''}`}>{itemText(item)}</span>
        {item.status === 'downloading' && <Bar percent={percentOfItem(item)} label={`Progress of ${item.name}`} />}
      </div>
      {active && (
        <button type="button" className="btn btn-secondary transfer-cancel" onClick={() => window.brita.cancelDownload(item.id)}>
          <X className="i" aria-hidden />
          Cancel
        </button>
      )}
      {item.again === true && (
        <button type="button" className="btn btn-secondary transfer-again" title={item.status === 'done' ? 'Fetch it again; the old file is replaced only when the new one is complete' : 'Try it again'} onClick={again}>
          <RotateCcw className="i" aria-hidden />
          Download again
        </button>
      )}
      {item.status === 'done' && (
        <button type="button" className="btn btn-secondary transfer-open" onClick={show}>
          <FolderOpen className="i" aria-hidden />
          Open folder
        </button>
      )}
    </li>
  )
}

/** The Downloads page: what is being saved right now, what waits, and what is finished. */
export function DownloadsPage() {
  const items = useMainState(NONE, readList, followList, 'the downloads')
  const [gone, setGone] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const sum = totals(items)
  const finished = items.some((item) => item.status === 'done' || item.status === 'failed')

  return (
    <div className="transfers">
      <header className="view-head">
        <span className="head-cover"><Download className="i" aria-hidden /></span>
        <div className="head-text">
          <h1>Downloads</h1>
          <p className="muted transfer-total">{totalText(items)}</p>
          {sum.running > 0 && <Bar percent={sum.percent} label="Progress of all downloads" />}
        </div>
        <button type="button" className="btn btn-secondary transfer-clear" disabled={!finished} onClick={() => window.brita.clearDownloads()}>
          Clear finished
        </button>
      </header>
      {gone && <p className="message warn" role="alert">That file is not there any more. It may have been moved or deleted.</p>}
      {refusal !== null && <p className="message warn" role="alert">{refusal}</p>}
      {items.length === 0
        ? <p className="muted transfer-empty">Nothing here yet. Open a page in the Browser and use the download button in the address bar.</p>
        : <ul className="transfer-list">{items.map((item) => <Entry key={item.id} item={item} onShown={(found) => setGone(!found)} onAgain={setRefusal} />)}</ul>}
    </div>
  )
}
