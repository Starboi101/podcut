import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import { loadDemoOnFirstOpen } from './lib/sample'
import { load } from './lib/store'
import './styles.css'

// Ask the browser to keep our data even when the phone is low on space.
void navigator.storage?.persist?.()

// Pick up a new version as soon as it's deployed: check on open, when the app
// comes back to the front, and hourly; the page reloads itself once it's ready.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const check = () => void reg.update().catch(() => {})
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
    window.setInterval(check, 60 * 60 * 1000)
  },
})
void load().then(loadDemoOnFirstOpen)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
