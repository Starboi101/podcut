import { Component, type ReactNode } from 'react'

declare global {
  interface Window {
    __audilioFail?: (msg: string, force?: boolean) => void
    __audilioStarted?: () => void
  }
}

// If a screen throws while drawing, React would leave an empty (black) page.
// Hand over to the safety net in index.html instead: it tries a fresh copy of
// the app once, then shows a light page with the error and a button.
export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  // The app has drawn: the safety net in index.html can stand down.
  componentDidMount() {
    window.__audilioStarted?.()
  }
  componentDidCatch(error: unknown) {
    const msg = error instanceof Error ? `${error.name}: ${error.message} @ ${location.hash || '#/'}` : String(error)
    console.error(error)
    window.__audilioFail?.(msg, true)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
