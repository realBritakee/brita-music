/** The page that folds the sidebar by itself (the Browser), and the page that opens it again (the library). */
const FOLDS = 'download'
const OPENS = 'library'

/**
 * Whether the sidebar is folded after going from one page to another.
 * Opening the Browser folds it, coming back to the library opens it; any other move, or staying on the same page, keeps the person's choice.
 */
export function foldedAfter(from: string, to: string, folded: boolean): boolean {
  if (from === to) return folded
  if (to === FOLDS) return true
  if (to === OPENS) return false
  return folded
}
