import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { useMusic } from './store'
import { applyTheme } from './theme'
import './styles/theme.css'
import './styles/pro.css'
import './styles/app.css'

// The settings page changes the theme; every part of this window follows at once.
applyTheme(useMusic.getState().prefs.theme)
useMusic.subscribe((state, before) => {
  if (state.prefs.theme !== before.prefs.theme) applyTheme(state.prefs.theme)
})
void useMusic.getState().start()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
