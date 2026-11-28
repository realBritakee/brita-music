import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { app, net, session } from 'electron'
import path from 'node:path'
import { createAdblock, type Adblock } from './adblock.ts'
import { listAddress } from './adblockModel.ts'
import { BROWSER_PARTITION } from './browserPane.ts'
import type { AdblockState } from '../shared/types.ts'

const FETCH_TIMEOUT_MS = 30000

/** Connects the ad blocker to the library and to the session of the Browser page. */
export function startAdblock(report: (state: AdblockState) => void): Adblock {
  // Only a development run (never the installed program) may take the lists from a test address.
  const testBase = (): string | undefined => (app.isPackaged ? undefined : process.env['BRITA_TEST_ADBLOCK_URL'] || undefined)
  const fetchList = async (url: string): Promise<Response> => {
    const response = await net.fetch(listAddress(url, testBase()), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    // The library would read an error page as filter rules, so a bad answer must fail here.
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    return response
  }
  const pages = () => session.fromPartition(BROWSER_PARTITION)
  return createAdblock<ElectronBlocker>({
    file: path.join(app.getPath('userData'), 'adblock', 'engine.bin'),
    fetchLists: () => ElectronBlocker.fromPrebuiltAdsAndTracking(fetchList),
    load: (data) => ElectronBlocker.deserialize(data),
    save: (engine) => engine.serialize(),
    attach: (engine) => { engine.enableBlockingInSession(pages()) },
    detach: (engine) => engine.disableBlockingInSession(pages()),
    now: () => Date.now(),
    report,
  })
}
