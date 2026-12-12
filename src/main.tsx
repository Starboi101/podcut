import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { loadDemoOnFirstOpen } from './lib/sample'
import { load } from './lib/store'
import './styles.css'

// Ask the browser to keep our data even when the phone is low on space.
void navigator.storage?.persist?.()
void load().then(loadDemoOnFirstOpen)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
