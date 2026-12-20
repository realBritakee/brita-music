// The head of the download menu: title and picture of the page the Browser shows.
import type { MediaPageCard } from '../shared/types.ts'
import { pictureAddress } from './collectorModel.ts'
import { nameFromPageTitle, videoLink } from './songDownloadModel.ts'

export interface ShownPage {
  tabId: number
  url: string
  title: string
}

export interface PageCardDeps {
  /** The page the Browser shows, or null before it has one. */
  shown(): ShownPage | null
  /** The picture of a file found in this tab, or null. */
  tabPicture(tabId: number): string | null
  /** True when this page of this tab asked for a copy protection key. */
  isProtected(tabId: number, pageUrl: string): boolean
  /** Fetches a picture and gives it back as a data address, or null. */
  fetchPicture(address: string): Promise<string | null>
  report(card: MediaPageCard): void
}

export interface PageCard {
  card(): MediaPageCard
  /** The page, its title or its found files changed: the menu hears of it when the card is different. */
  refresh(): void
}

/** YouTube pictures fetched so far, by video address; a video's picture is fetched once. */
const MAX_PICTURES = 50

export function createPageCard(deps: PageCardDeps): PageCard {
  const pictures = new Map<string, string | null>()
  let told = ''

  function fetchOnce(link: string): void {
    if (pictures.has(link)) return
    if (pictures.size >= MAX_PICTURES) pictures.clear()
    pictures.set(link, null)
    deps.fetchPicture(pictureAddress(link))
      .then((picture) => {
        pictures.set(link, picture)
        if (picture !== null) refresh()
      })
      .catch((error: unknown) => console.error('Could not fetch the picture of the shown video', error))
  }

  function card(): MediaPageCard {
    const page = deps.shown()
    if (page === null) return { title: 'Browser', picture: null }
    const shown = pageCard(page)
    return deps.isProtected(page.tabId, page.url) ? { ...shown, protected: true } : shown
  }

  function pageCard(page: ShownPage): MediaPageCard {
    const video = videoLink(page.url)
    const title = video === null ? page.title.trim() || 'Browser' : nameFromPageTitle(page.title)
    const found = deps.tabPicture(page.tabId)
    if (found !== null || video === null) return { title, picture: found }
    fetchOnce(video)
    return { title, picture: pictures.get(video) ?? null }
  }

  function refresh(): void {
    const next = card()
    const text = JSON.stringify(next)
    if (text === told) return
    told = text
    deps.report(next)
  }

  return { card, refresh }
}
