// The right-click menu of a web page. It only says what stands in it; browserPane.ts shows it and does the work.
import { isAllowedAddress } from '../shared/address.ts'
import { linksIn } from './collectorModel.ts'

/** What was right-clicked: the part of Electron's `context-menu` details the menu needs. */
export interface PageMenuTarget {
  linkURL: string
  srcURL: string
  mediaType: string
  selectionText: string
  isEditable: boolean
  formControlType: string
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean }
}

export interface PageMenuActions {
  canOpenTab: boolean
  canGoBack: boolean
  canGoForward: boolean
  openTab(url: string): void
  collect(url: string): void
  copyText(text: string): void
  search(text: string): void
  edit(command: 'cut' | 'copy' | 'paste' | 'selectAll'): void
  back(): void
  forward(): void
  reload(): void
}

export interface PageMenuItem {
  label?: string
  type?: 'separator'
  enabled?: boolean
  click?: () => void
}

const SHOWN_WORDS = 30

/** Marked text as part of a label: one line, shortened, and "&" not read as a shortcut letter. */
function inLabel(text: string): string {
  const line = text.replace(/\s+/g, ' ')
  const short = line.length > SHOWN_WORDS ? `${line.slice(0, SHOWN_WORDS)}…` : line
  return short.replaceAll('&', '&&')
}

function linkItems(url: string, actions: PageMenuActions): PageMenuItem[] {
  if (!isAllowedAddress(url)) return []
  // The collector takes the same links as "Paste links": YouTube videos and playlists.
  const [link] = linksIn(url)
  return [
    { label: 'Open in new tab', enabled: actions.canOpenTab, click: () => actions.openTab(url) },
    ...(link === undefined ? [] : [{ label: 'Collect link', click: () => actions.collect(link) }]),
    { label: 'Copy link address', click: () => actions.copyText(url) },
  ]
}

function textItems(target: PageMenuTarget, actions: PageMenuActions): PageMenuItem[] {
  const marked = target.selectionText.trim()
  // A password is never shown in the menu or sent to a search.
  const search: PageMenuItem[] = marked === '' || target.formControlType === 'input-password' ? [] : [{ label: `Search for “${inLabel(marked)}”`, enabled: actions.canOpenTab, click: () => actions.search(marked) }]
  if (!target.isEditable) return marked === '' ? [] : [{ label: 'Copy', click: () => actions.edit('copy') }, ...search]
  const { canCut, canCopy, canPaste, canSelectAll } = target.editFlags
  return [
    { label: 'Cut', enabled: canCut, click: () => actions.edit('cut') },
    { label: 'Copy', enabled: canCopy, click: () => actions.edit('copy') },
    { label: 'Paste', enabled: canPaste, click: () => actions.edit('paste') },
    { label: 'Select all', enabled: canSelectAll, click: () => actions.edit('selectAll') },
    ...search,
  ]
}

function pictureItems(target: PageMenuTarget, actions: PageMenuActions): PageMenuItem[] {
  if (target.mediaType !== 'image' || !isAllowedAddress(target.srcURL)) return []
  return [{ label: 'Copy picture address', click: () => actions.copyText(target.srcURL) }]
}

/** The groups that fit what was clicked, a line between them; the page's own moves are always last. */
export function pageMenuItems(target: PageMenuTarget, actions: PageMenuActions): PageMenuItem[] {
  const moves: PageMenuItem[] = [
    { label: 'Back', enabled: actions.canGoBack, click: actions.back },
    { label: 'Forward', enabled: actions.canGoForward, click: actions.forward },
    { label: 'Reload', click: actions.reload },
  ]
  const groups = [linkItems(target.linkURL, actions), pictureItems(target, actions), textItems(target, actions), moves]
  return groups.filter((group) => group.length > 0).flatMap((group, i) => (i === 0 ? group : [{ type: 'separator' as const }, ...group]))
}
