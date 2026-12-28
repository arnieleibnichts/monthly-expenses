import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { isFramed } from './pwa/device'
import './ui/styles.css'

const root = document.getElementById('root')!
if (isFramed()) {
  // GitHub Pages cannot send the header that forbids framing, so the app refuses by itself.
  root.textContent = 'For your safety, this app does not run inside another page. Open it in its own tab.'
} else {
  createRoot(root).render(<StrictMode><App /></StrictMode>)
}
