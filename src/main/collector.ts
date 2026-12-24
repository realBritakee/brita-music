// The link collector: links wait here with title, length and picture until the person starts them into the queue.
import type { CollectorEntry, DownloadFormat } from '../shared/types.ts'
import { canTidy, COLLECTOR_MESSAGES, fileEntry, infoArgs, infoProblem, isPlaylist, MAX_ENTRIES, newEntry, parseInfoLine, pictureAddress, placeIn, tidyMessage, type PlaylistInfo } from './collectorModel.ts'
import { safeFileName } from './mediaModel.ts'
import { tidyName } from '../shared/episodeName.ts'
import { readPlaylistInfo, type RunHelper } from './playlistReader.ts'
import { ownFolderName } from '../shared/folderName.ts'
import { DEFAULT_FORMAT } from '../shared/formats.ts'
import { playlistId } from './songDownloadModel.ts'

/** How many links are read at the same time. */
const READ_AT_ONCE = 2

export interface CollectorDeps {
  load(): Promise<CollectorEntry[]>
  save(entries: CollectorEntry[]): Promise<void>
  /** The full path of the downloader, or null while it is not ready. */
  helper(): string | null
  /** Runs the helper once and gives back what it printed. */
  run: RunHelper
  /** Fetches a picture and gives it back as a data address, or null. */
  picture(address: string): Promise<string | null>
  report(entries: CollectorEntry[]): void
  /** Puts a link into the download queue, into the folder and under the name the entry asks for. Plain words if it cannot start, else null. */
  start(entry: CollectorEntry): string | null
  /** The same for a found file, which is saved as it is. */
  startFile(entry: CollectorEntry): string | null
}

/** A media file found in the Browser, as the download menu hands it over. */
export interface FileToCollect {
  url: string
  name: string
  picture: string | null
  file: NonNullable<CollectorEntry['file']>
}

export interface Collector {
  /** Resolves once the stored list is read. */
  ready: Promise<void>
  list(): CollectorEntry[]
  /** Adds links that are not there yet. `title` names a single link until its real title is read. Plain words if not all fit, else null. */
  add(links: string[], title?: string | null, format?: DownloadFormat): string | null
  /** Adds a playlist that is read already as a group of its songs. Plain words if not all fit, else null. */
  addPlaylist(link: string, info: PlaylistInfo, format: DownloadFormat): string | null
  /** Adds found files that are not there yet; they need no reading. Plain words if not all fit, else null. */
  addFiles(files: FileToCollect[]): string | null
  remove(links: string[]): void
  setFormat(links: string[], format: DownloadFormat): void
  /** Gives the entries a folder of their own (a name `ownFolderName` accepts), or takes it off when the name leaves nothing. */
  setFolder(links: string[], name: string): void
  /** "Fix names": episodes and films get their proper name, episodes also their season's folder. Plain words if some names were not clear, else null. */
  tidy(links: string[]): string | null
  /** Gives one entry the person's own name; an empty one changes nothing. */
  rename(link: string, name: string): void
  /** Puts the entries into the queue, in the collector's order; started ones leave the collector. Plain words if some could not start, else null. */
  start(links: string[]): string | null
  /** The downloader became ready: entries without a title are read now. */
  helperReady(): void
}

export function createCollector(deps: CollectorDeps): Collector {
  let entries: CollectorEntry[] = []
  const reading = new Set<string>()
  let writing: Promise<void> = Promise.resolve()

  const list = (): CollectorEntry[] => entries.map((entry) => ({ ...entry }))

  function changed(): void {
    const snapshot = list()
    deps.report(snapshot)
    writing = writing.then(() => deps.save(snapshot)).catch((error: unknown) => console.error('Could not save the link collector', error))
  }

  async function readPicture(link: string): Promise<string | null> {
    try {
      return await deps.picture(pictureAddress(link))
    } catch (error) {
      console.error('Could not fetch the picture of a collected link', error)
      return null
    }
  }

  async function readInfo(exe: string, link: string): Promise<Partial<CollectorEntry>> {
    try {
      const ended = await deps.run(exe, infoArgs(link))
      const info = ended.stdout.split(/\r?\n/).map(parseInfoLine).find((line) => line !== null) ?? null
      if (ended.code === 0 && info !== null) return { title: info.title === '' ? null : info.title, duration: info.duration, state: 'ready', message: null }
      console.error('Could not read a collected link', ended.code, ended.stderr.slice(-600))
      return { state: 'problem', message: infoProblem(ended.stderr) }
    } catch (error) {
      console.error('The downloader could not read a collected link', error)
      return { state: 'problem', message: COLLECTOR_MESSAGES.noInfo }
    }
  }

  /**
   * The playlist's entry makes way for its songs, in its place and with its format. A song that
   * waits on its own already joins the group; one in another playlist stays there. Songs beyond the limit are left out;
   * false then.
   */
  function expand(link: string, info: PlaylistInfo): boolean {
    const at = entries.findIndex((entry) => entry.link === link)
    if (at < 0) return true
    const format = entries[at].format
    // A folder chosen for the playlist's link goes with its songs.
    const folder = entries[at].folder === undefined ? {} : { folder: entries[at].folder }
    const joining = new Set(info.songs.map((song) => song.link))
    const before = entries.slice(0, at).filter((entry) => !joining.has(entry.link) || entry.list !== undefined)
    const after = entries.slice(at + 1).filter((entry) => !joining.has(entry.link) || entry.list !== undefined)
    const taken = new Set([...before, ...after].map((entry) => entry.link))
    const room = MAX_ENTRIES - before.length - after.length
    const missing = info.songs.filter((song) => !taken.has(song.link))
    const group: CollectorEntry[] = missing
      .slice(0, Math.max(0, room))
      .map((song) => ({ ...newEntry(song.link, song.title === '' ? null : song.title, format), duration: song.duration, state: 'ready' as const, list: placeIn(link, info.title, song.position, info.total), ...folder }))
    entries = [...before, ...group, ...after]
    changed()
    const first = group[0]
    if (first !== undefined) void pictureOfGroup(first.link)
    return group.length === missing.length
  }

  /** The group's header shows the picture of its first song. */
  async function pictureOfGroup(link: string): Promise<void> {
    const picture = await readPicture(link)
    const entry = entries.find((item) => item.link === link)
    if (picture === null || entry === undefined) return
    entry.picture = picture
    changed()
  }

  async function readPlaylist(exe: string, link: string): Promise<void> {
    reading.add(link)
    const info = await readPlaylistInfo(deps.run, exe, link)
    reading.delete(link)
    const entry = entries.find((item) => item.link === link)
    if (entry !== undefined && typeof info === 'string') {
      Object.assign(entry, { state: 'problem', message: info })
      changed()
    } else if (entry !== undefined && typeof info !== 'string') {
      if (entry.title === null) entry.title = info.title
      expand(link, info)
    }
    pumpReading()
  }

  async function read(exe: string, link: string): Promise<void> {
    if (isPlaylist(link)) return readPlaylist(exe, link)
    reading.add(link)
    const before = entries.find((entry) => entry.link === link)
    const [info, picture] = await Promise.all([readInfo(exe, link), before?.picture ? Promise.resolve(before.picture) : readPicture(link)])
    reading.delete(link)
    const entry = entries.find((item) => item.link === link)
    // The person may have removed or started it meanwhile.
    if (entry !== undefined) {
      // A name given meanwhile stays.
      Object.assign(entry, info, { picture }, entry.named === true ? { title: entry.title } : {})
      // Without a real title the page's title stays.
      if (entry.title === null) entry.title = before?.title ?? null
      changed()
    }
    pumpReading()
  }

  /** Starts reading entries that wait for their title, a few at a time. */
  function pumpReading(): void {
    const waiting = entries.filter((entry) => entry.state === 'reading' && !reading.has(entry.link))
    if (waiting.length === 0) return
    const exe = deps.helper()
    if (exe === null) {
      let told = false
      for (const entry of waiting) {
        if (entry.message === COLLECTOR_MESSAGES.noHelper) continue
        entry.message = COLLECTOR_MESSAGES.noHelper
        told = true
      }
      if (told) changed()
      return
    }
    for (const entry of waiting) {
      if (reading.size >= READ_AT_ONCE) return
      entry.message = null
      void read(exe, entry.link)
    }
  }

  const ready = deps.load().then(
    (stored) => {
      entries = stored
      deps.report(list())
      pumpReading()
    },
    (error: unknown) => console.error('Could not read the link collector', error),
  )

  const pick = (links: string[]): Set<string> => new Set(links)

  return {
    ready,
    list,
    add(links, title = null, format = DEFAULT_FORMAT) {
      let full = false
      let added = 0
      for (const link of links) {
        if (entries.some((entry) => entry.link === link)) continue
        if (entries.length >= MAX_ENTRIES) {
          full = true
          break
        }
        entries.push(newEntry(link, links.length === 1 ? title : null, format))
        added += 1
      }
      if (added > 0) {
        changed()
        pumpReading()
      }
      return full ? COLLECTOR_MESSAGES.full : null
    },
    addPlaylist(link, info, format) {
      const entry = newEntry(link, info.title, format)
      const waiting = entries.findIndex((item) => item.link === link)
      // Songs of it that wait already keep their group; the missing ones join it.
      const id = playlistId(link)
      const after = entries.findLastIndex((item) => item.list?.id === id)
      if (waiting >= 0) entries[waiting] = entry
      else entries.splice(after < 0 ? entries.length : after + 1, 0, entry)
      return expand(link, info) ? null : COLLECTOR_MESSAGES.full
    },
    addFiles(files) {
      let full = false
      let added = 0
      for (const found of files) {
        if (entries.some((entry) => entry.link === found.url)) continue
        if (entries.length >= MAX_ENTRIES) {
          full = true
          break
        }
        entries.push(fileEntry(found.url, found.name, found.picture, found.file))
        added += 1
      }
      if (added > 0) changed()
      return full ? COLLECTOR_MESSAGES.full : null
    },
    remove(links) {
      const gone = pick(links)
      const before = entries.length
      entries = entries.filter((entry) => !gone.has(entry.link))
      if (entries.length !== before) changed()
    },
    setFormat(links, format) {
      const chosen = pick(links)
      let any = false
      for (const entry of entries) {
        // A found file is saved as it is.
        if (!chosen.has(entry.link) || entry.format === format || entry.file !== undefined) continue
        entry.format = format
        any = true
      }
      if (any) changed()
    },
    setFolder(links, name) {
      const chosen = pick(links)
      const folder = ownFolderName(name)
      let any = false
      for (const entry of entries) {
        if (!chosen.has(entry.link) || (entry.folder ?? null) === folder) continue
        if (folder === null) delete entry.folder
        else entry.folder = folder
        any = true
      }
      if (any) changed()
    },
    tidy(links) {
      const chosen = pick(links)
      const asked = entries.filter((entry) => chosen.has(entry.link) && canTidy(entry))
      let unclear = 0
      let any = false
      for (const entry of asked) {
        const tidy = tidyName(entry.title ?? '')
        if (tidy === null) {
          unclear += 1
          continue
        }
        Object.assign(entry, { title: tidy.name, named: true })
        if (tidy.series === null) delete entry.series
        else entry.series = tidy.series
        any = true
      }
      if (any) changed()
      return tidyMessage(unclear, asked.length)
    },
    rename(link, name) {
      const entry = entries.find((item) => item.link === link)
      const title = safeFileName(name)
      if (entry === undefined || isPlaylist(link) || title === '' || title === entry.title) return
      Object.assign(entry, { title, named: true })
      // An episode's folder follows its new name; a name that is no episode has none.
      const series = entry.series === undefined ? null : tidyName(title)?.series ?? null
      if (series === null) delete entry.series
      else entry.series = series
      changed()
    },
    start(links) {
      const chosen = pick(links)
      let refusal: string | null = null
      const started = new Set<string>()
      for (const entry of entries) {
        if (!chosen.has(entry.link)) continue
        // A playlist that is not listed yet has no songs to start.
        if (isPlaylist(entry.link)) {
          if (entry.state === 'reading') refusal ??= COLLECTOR_MESSAGES.listWaits
          continue
        }
        const message = entry.file === undefined ? deps.start(entry) : deps.startFile(entry)
        if (message === null) started.add(entry.link)
        else refusal ??= message
      }
      if (started.size > 0) {
        entries = entries.filter((entry) => !started.has(entry.link))
        changed()
      }
      return refusal
    },
    helperReady() {
      pumpReading()
    },
  }
}
