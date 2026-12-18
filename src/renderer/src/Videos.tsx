import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Clapperboard, Film, Folder, Maximize, X } from 'lucide-react'
import type { Song, VideoFolderTile, VideoListing } from '../../shared/types'
import { isVideoExt } from '../../shared/videos'
import { folderLabels } from './queue'
import { AddVideoFolderButton } from './Settings'
import { pictureFullScreen, showPictureIn, useMusic } from './store'

/** A picture of a video (its cover or a still); without one, an icon. */
function TilePicture({ path, Icon }: { path: string | null; Icon: typeof Film }) {
  const [missing, setMissing] = useState(false)
  useEffect(() => setMissing(false), [path])
  return (
    <span className="tile-picture">
      {path === null || missing
        ? <Icon className="i" aria-hidden />
        : <img src={window.brita.coverUrl(path)} alt="" loading="lazy" onError={() => setMissing(true)} />}
    </span>
  )
}

function FolderTileButton({ tile, label }: { tile: VideoFolderTile; label: string }) {
  const openVideoFolder = useMusic((state) => state.openVideoFolder)
  return (
    <li>
      <button type="button" className="tile tile-folder" title={tile.path} onClick={() => openVideoFolder(tile.path)}>
        <TilePicture path={tile.picture} Icon={Folder} />
        <span className="tile-name"><Folder className="i" aria-hidden />{label}</span>
      </button>
    </li>
  )
}

function VideoTileButton({ video, list }: { video: Song; list: Song[] }) {
  const playing = useMusic((state) => state.current?.path === video.path)
  const playVideo = useMusic((state) => state.playVideo)
  return (
    <li>
      <button type="button" className={`tile tile-video${playing ? ' playing' : ''}`} aria-current={playing ? 'true' : undefined} title={video.title} onClick={() => playVideo(video, list)}>
        <TilePicture path={video.path} Icon={Film} />
        <span className="tile-name">{video.title}</span>
      </button>
    </li>
  )
}

/** The playing video, large, above the tiles. Putting it away keeps it playing in the corner. */
function Stage() {
  const current = useMusic((state) => state.current)
  const closeStage = useMusic((state) => state.closeStage)
  const host = useRef<HTMLDivElement>(null)
  const shown = current !== null && isVideoExt(current.ext)

  useLayoutEffect(() => {
    if (!shown || host.current === null) return
    return showPictureIn(host.current)
  }, [shown])

  if (!shown) return null
  return (
    <section className="stage" aria-label={`Video: ${current.title}`}>
      <div className="stage-host" ref={host} onDoubleClick={pictureFullScreen} />
      <div className="stage-bar">
        <span className="stage-title" title={current.title}>{current.title}</span>
        <button type="button" className="btn btn-secondary btn-small" onClick={pictureFullScreen} title="Full screen (double-click the picture)">
          <Maximize className="i" aria-hidden />
          Full screen
        </button>
        <button type="button" className="btn btn-secondary btn-small" onClick={closeStage} title="Put the picture away; the video keeps playing">
          <X className="i" aria-hidden />
          Close
        </button>
      </div>
    </section>
  )
}

/** The path at the top: the list of video folders (when there are several), then each folder down to the open one. */
function Trail({ trail, roots }: { trail: VideoFolderTile[]; roots: number }) {
  const openVideoFolder = useMusic((state) => state.openVideoFolder)
  const steps: Array<{ name: string; path: string | null }> = roots > 1 ? [{ name: 'Video folders', path: null }] : []
  steps.push(...trail.map((tile) => ({ name: tile.name, path: tile.path })))
  return (
    <nav className="trail" aria-label="Folder path">
      {steps.map((step, index) => {
        const last = index === steps.length - 1
        return (
          <span key={step.path ?? 'top'} className="trail-step">
            {index > 0 && <ChevronRight className="i trail-sep" aria-hidden />}
            {last
              ? <span className="trail-here" aria-current="location">{step.name}</span>
              : <button type="button" className="trail-link" onClick={() => openVideoFolder(step.path)}>{step.name}</button>}
          </span>
        )
      })}
    </nav>
  )
}

/** Reads the open folder, again whenever something inside a video folder changes. */
function useListing(folder: string | null): VideoListing | null {
  const [listing, setListing] = useState<VideoListing | null>(null)
  useEffect(() => {
    if (folder === null) {
      setListing(null)
      return
    }
    let live = true
    const read = () => {
      window.brita.listVideos(folder)
        .then((next) => { if (live) setListing(next) })
        .catch((error: unknown) => console.error('Could not read the video folder', error))
    }
    read()
    const stop = window.brita.onVideosChanged(read)
    return () => {
      live = false
      stop()
    }
  }, [folder])
  return listing
}

function Empty() {
  return (
    <div className="videos-empty">
      <p className="muted">Add a folder with videos, for example your Videos folder. Its folders and videos show here as tiles, and a click plays a video large.</p>
      <AddVideoFolderButton primary />
    </div>
  )
}

/** The Videos page: video folders, their folders and videos as tiles with pictures, and the playing video large. */
export function VideosPage() {
  const roots = useMusic((state) => state.videoFolders)
  const chosen = useMusic((state) => state.videoFolder)
  const stageOpen = useMusic((state) => state.stageOpen)
  // With one video folder the page opens it at once; with several it starts with their list.
  const folder = chosen ?? (roots.length === 1 ? roots[0] : null)
  const listing = useListing(folder)
  const shown = listing !== null && listing.folder === folder ? listing : null
  const labels = folderLabels(roots)
  const count = shown === null ? null : shown.folders.length + shown.videos.length

  return (
    <div className="videos">
      <header className="view-head">
        <span className="head-cover"><Clapperboard className="i" aria-hidden /></span>
        <div className="head-text">
          <h1>Videos</h1>
          {roots.length > 0 && folder !== null && shown !== null && <Trail trail={shown.trail} roots={roots.length} />}
          {roots.length > 1 && folder === null && <p className="muted">{roots.length} video folders</p>}
        </div>
      </header>
      {stageOpen && <Stage />}
      {roots.length === 0 && <Empty />}
      {shown?.problem != null && <p className="message warn videos-message" role="alert">{shown.problem}</p>}
      {roots.length > 1 && folder === null && (
        <ul className="tiles">
          {roots.map((root, index) => <FolderTileButton key={root} tile={{ name: labels[index], path: root, picture: null }} label={labels[index]} />)}
        </ul>
      )}
      {shown !== null && shown.problem === null && count === 0 && <p className="muted videos-message">No videos or folders here. Kira Music lists MP4, WebM, MKV and M4V files.</p>}
      {shown !== null && count !== null && count > 0 && (
        <ul className="tiles">
          {shown.folders.map((tile) => <FolderTileButton key={tile.path} tile={tile} label={tile.name} />)}
          {shown.videos.map((video) => <VideoTileButton key={video.path} video={video} list={shown.videos} />)}
        </ul>
      )}
    </div>
  )
}
