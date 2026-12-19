import { copyFile, rm } from 'node:fs/promises'
import { renameWithRetry } from './persist.ts'

/**
 * "Download again": puts a complete new file in place of an old one. It is copied next to the old file first (the side
 * folder may be on another drive), then renamed over it in one move, so the old file is never lost to a broken copy.
 */
export async function replaceFile(from: string, to: string): Promise<void> {
  const next = `${to}.kira-new`
  await copyFile(from, next)
  try {
    await renameWithRetry(next, to)
  } catch (error) {
    await rm(next, { force: true })
    throw error
  }
}
