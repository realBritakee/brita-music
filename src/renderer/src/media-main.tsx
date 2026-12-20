import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MediaMenu } from './MediaMenu'
import { followTheme } from './theme'
import './styles/theme.css'
import './styles/pro.css'
import './styles/app.css'
import './styles/media.css'

followTheme()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MediaMenu />
  </StrictMode>,
)
