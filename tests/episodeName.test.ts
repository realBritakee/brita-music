import assert from 'node:assert/strict'
import test from 'node:test'
import { seasonFolder, tidyName } from '../src/shared/episodeName.ts'

const nameOf = (text: string): string | null => tidyName(text, 2026)?.name ?? null

test('a counted episode goes into Season 01 with three digits (Chris\'s real page titles)', () => {
  const kai = { show: 'Dragonball Z Kai', season: 1 }
  assert.deepEqual(tidyName('Dragonball.Z.Kai.Ep.078.German.AC3.720p.BluRay.x264-AST4u.mp4 ansehen - VOE Content Delivery Network (CDN) & Video Cloud'), { name: 'Dragonball Z Kai S01E078', series: kai })
  assert.deepEqual(tidyName('Dragonball Z Kai Ep 066 German AC3 720p BluRay x264-AST4u.mp4'), { name: 'Dragonball Z Kai S01E066', series: kai })
  assert.equal(nameOf('Dragonball.Z.Kai.Ep.077.German.AC3.720p.BluRay.x264-AST4u'), 'Dragonball Z Kai S01E077')
  assert.equal(nameOf('One Piece Folge 1071'), 'One Piece S01E1071')
  assert.equal(nameOf('Naruto - Episode 5 ansehen'), 'Naruto S01E005')
})

test('an episode with a season keeps it', () => {
  assert.deepEqual(tidyName('Fallout.S02E03.German.DL.1080p.WEB.h264-GRP.mkv'), { name: 'Fallout S02E03', series: { show: 'Fallout', season: 2 } })
  assert.equal(nameOf('Fallout.2024.S01E08.German.1080p'), 'Fallout S01E08')
  assert.equal(nameOf('Dragon Ball Super (2015) - S05E55 - Finale.mp4'), 'Dragon Ball Super S05E55')
  assert.equal(nameOf('Vikings Staffel 4 Folge 20'), 'Vikings S04E20')
  assert.equal(nameOf('prison_break_1x07_720p'), 'prison break S01E07')
  assert.equal(nameOf('Dragonball Z Kai S03E11'), 'Dragonball Z Kai S03E11', 'a tidy name stays as it is')
  assert.equal(nameOf('Dragonball Z Kai S01E078'), 'Dragonball Z Kai S01E078', 'pressing the button twice changes nothing')
})

test('a film\'s release name becomes title and year', () => {
  assert.deepEqual(tidyName('Alien.Romulus.2024.German.DL.1080p.BluRay.x264-GRP.mp4', 2026), { name: 'Alien Romulus (2024)', series: null })
  assert.equal(nameOf('Blade.Runner.2049.2017.German.1080p.BluRay.mkv'), 'Blade Runner 2049 (2017)')
  assert.equal(nameOf('1917.2019.German.1080p.mkv'), '1917 (2019)')
  assert.equal(nameOf('2012 (2009) German 720p'), '2012 (2009)')
})

test('anything unclear is left alone', () => {
  const unclear = [
    '', 'video', 'Live in Berlin 2019', 'My holiday 1920x1080', 'Some.Film.German.1080p.mkv', '2024.German.1080p', 'S01E05', 'Ep 5',
    'Fallout.S01E01-E02.German.720p', 'Fallout.S01E01E02.German.720p', 'Blade.Runner.2049.German.1080p', 'Rick Astley - Never Gonna Give You Up',
  ]
  for (const text of unclear) assert.equal(tidyName(text, 2026), null, text)
})

test('names stay safe for Windows', () => {
  assert.deepEqual(tidyName('What If...? S01E02')?.series, { show: 'What If', season: 1 })
  assert.deepEqual(tidyName('..\\..\\Evil: Show S01E02')?.series?.show.includes('\\'), false)
  assert.equal(tidyName('CON S01E02'), null)
  assert.equal(seasonFolder(1), 'Season 01')
  assert.equal(seasonFolder(12), 'Season 12')
})
