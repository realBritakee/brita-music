import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { UpdateWindow } from './UpdateWindow'
import './styles/theme.css'
import './styles/update.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UpdateWindow />
  </StrictMode>,
)
