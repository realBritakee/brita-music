import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Mini } from './Mini'
import { followTheme } from './theme'
import './styles/theme.css'
import './styles/pro.css'
import './styles/mini.css'

followTheme()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mini />
  </StrictMode>,
)
