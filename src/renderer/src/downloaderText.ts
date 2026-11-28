// Which strips show above the browser for each state of the download helper. Plain functions, so they can be tested.
import type { DownloaderState } from '../../shared/types.ts'

/** The helper's own strip is only needed while there is no working helper. */
export function helperStripShown(helper: DownloaderState): boolean {
  if (helper.kind === 'working') return helper.what === 'download'
  return helper.kind !== 'ready'
}

/** True when there is a helper on this PC, also while it updates itself, so the song strip does not jump away. */
export function helperInstalled(helper: DownloaderState): boolean {
  if (helper.kind === 'working') return helper.what === 'update'
  return helper.kind === 'ready'
}
