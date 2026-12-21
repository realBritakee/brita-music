// Reads series and film names out of release names, as sites give them: "Show.Ep.078.German.720p.x264-GRP.mp4 ansehen - Site".
import { ownFolderName } from './folderName.ts'
import type { SeriesPlace } from './types.ts'

export interface TidyName {
  /** The file name without extension: `Show S01E078` or `Film (2024)`. */
  name: string
  /** Set for an episode: the folders it belongs into. */
  series: SeriesPlace | null
}

/** Everything from the video ending on is the site's own text. */
const VIDEO_ENDING = /\.(?:mp4|mkv|avi|webm|m4v|mov)\b.*$/i
const SITE_WORDS = /\s+(?:kostenlos\s+)?(?:online\s+)?(?:ansehen|anschauen)\b.*$/i
/** Words only a release name holds. A year alone does not make a film: "Live in Berlin 2019" may be a concert. */
const RELEASE_TAG = /\b(?:\d{3,4}p|4k|uhd|blu-?ray|bdrip|brrip|dvdrip|hdtv|web-?dl|web-?rip|[xh] ?26[45]|hevc|e?ac3|dts|aac)\b/i
const LANGUAGE_TAG = /\b(?:german|deutsch)\b/i

/** One file with two episodes (`S01E01-E02`, `S01E01E02`) has no single number, so it is left alone. */
const TWO_EPISODES = /E\d{1,4}\s*[-+&]?\s*E\d{1,4}\b/i
/** `S03E11`, `S03 E11`, `Staffel 3 Folge 11`, `Season 3 Episode 11`. */
const SEASON_EPISODE = /^(.*?)[\s([-]*\b(?:S|Staffel\s*|Season\s*)(\d{1,2})[\s,-]*(?:E|Folge\s*|Episode\s*)(\d{1,4})\b/i
const CROSS_EPISODE = /^(.*?)[\s([-]*\b(\d{1,2})x(\d{2,3})\b/i
/** An episode that is only counted: `Ep.078`, `Episode 78`, `Folge 78`, `E078`. */
const COUNTED_EPISODE = /^(.*?)[\s([-]*\b(?:Ep|Episode|Folge|E)\s*(\d{1,4})\b/i

const YEAR = /\b(?:19|20)\d{2}\b/g

/** The name with plain spaces, without the site's words. Dots only stand for spaces where there are no real ones. */
function plainText(text: string): string {
  const own = text.replace(VIDEO_ENDING, '').replace(SITE_WORDS, '').trim()
  const spaced = /\s/.test(own) ? own.replace(/_/g, ' ') : own.replace(/[._]/g, ' ')
  return spaced.replace(/^\[[^\]]*\]\s*/, '').replace(/\s+/g, ' ').trim()
}

/** The show's name without a year or loose signs at its end; null when nothing usable is left. */
function showName(text: string): string | null {
  const trimmed = text.replace(/[\s([-]+$/, '')
  const bare = trimmed.replace(/\s*[([]?\b(?:19|20)\d{2}\b[)\]]?$/, '').trim()
  return ownFolderName(bare === '' ? trimmed : bare)
}

function episode(show: string, season: number, number: number, digits: number): TidyName | null {
  const clean = showName(show)
  if (clean === null) return null
  const place = `S${String(season).padStart(2, '0')}E${String(number).padStart(digits, '0')}`
  return { name: `${clean} ${place}`, series: { show: clean, season } }
}

/** A film's release name holds its year and at least one technical or language word. The last sensible year counts: "1917 2019". */
function film(text: string, thisYear: number): TidyName | null {
  if (!RELEASE_TAG.test(text) && !LANGUAGE_TAG.test(text)) return null
  const year = [...text.matchAll(YEAR)].findLast((match) => match.index > 0 && Number(match[0]) <= thisYear + 1)
  if (year === undefined) return null
  const title = ownFolderName(text.slice(0, year.index).replace(RELEASE_TAG, '').replace(/[\s([-]+$/, ''))
  return title === null ? null : { name: `${title} (${year[0]})`, series: null }
}

/**
 * The tidy name of an episode or a film, or null when the text does not clearly name one. A counted episode goes into
 * Season 01 with three digits, since its season is not known (Chris, 2026-12-21).
 */
export function tidyName(text: string, thisYear: number = new Date().getFullYear()): TidyName | null {
  const plain = plainText(text)
  if (TWO_EPISODES.test(plain)) return null
  const placed = SEASON_EPISODE.exec(plain) ?? CROSS_EPISODE.exec(plain)
  if (placed !== null) return episode(placed[1], Number(placed[2]), Number(placed[3]), Math.max(2, placed[3].length))
  const counted = COUNTED_EPISODE.exec(plain)
  if (counted !== null) return episode(counted[1], 1, Number(counted[2]), 3)
  return film(plain, thisYear)
}

/** The name of a season's folder, as in `Season 01`. */
export function seasonFolder(season: number): string {
  return `Season ${String(season).padStart(2, '0')}`
}
