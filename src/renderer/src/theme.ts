import type { ThemeName } from '../../shared/types'

/** Puts the theme on the page root; the styles pick their token set from `data-theme` (DESIGN.md). */
export function applyTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme
}

/** For the mini player and the download menu: start with the saved theme and follow every change. */
export function followTheme(): void {
  applyTheme('classic')
  window.brita.theme().then(applyTheme).catch((error: unknown) => console.error('Could not read the theme', error))
  window.brita.onTheme(applyTheme)
}
