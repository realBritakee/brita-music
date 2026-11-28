import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MediaMenu } from './MediaMenu'
import './styles/theme.css'
import './styles/app.css'
import './styles/media.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MediaMenu />
  </StrictMode>,
)
