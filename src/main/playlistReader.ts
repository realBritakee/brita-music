// Reads the list of a YouTube playlist through the downloader. Nothing is saved.
import { COLLECTOR_MESSAGES, infoProblem, listArgs, parseListOutput, type PlaylistInfo } from './collectorModel.ts'
import { SONG_MESSAGES } from './songDownloadModel.ts'

/** Runs the helper once and gives back what it printed. */
export type RunHelper = (exe: string, args: readonly string[]) => Promise<{ code: number | null; stdout: string; stderr: string }>

/** Plain words for a playlist that could not be read. */
function listProblem(stderr: string): string {
  const reason = infoProblem(stderr)
  return reason === SONG_MESSAGES.ageOrLogin ? reason : COLLECTOR_MESSAGES.noList
}

/** The playlist's title and songs, or plain words why it could not be read. */
export async function readPlaylistInfo(run: RunHelper, exe: string, link: string): Promise<PlaylistInfo | string> {
  try {
    const ended = await run(exe, listArgs(link))
    const info = parseListOutput(ended.stdout)
    if (ended.code === 0 && info !== null) return info.songs.length === 0 ? COLLECTOR_MESSAGES.emptyList : info
    console.error('Could not read a playlist', ended.code, ended.stderr.slice(-600))
    return listProblem(ended.stderr)
  } catch (error) {
    console.error('The downloader could not read a playlist', error)
    return COLLECTOR_MESSAGES.noList
  }
}
