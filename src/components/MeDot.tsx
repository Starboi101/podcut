import { Link } from 'react-router-dom'
import { useData } from '../lib/store'
import { useTestAccount } from '../lib/testAccount'
import { haptic } from '../lib/util'

// "You" lives up here now: a small round face in the top corner of the main
// screens. It opens the You page (account, name, demo work, install).
export function MeDot() {
  const d = useData()
  const email = useTestAccount()
  const name = d.me.name && d.me.name !== 'You' ? d.me.name : (email ?? '')
  const letter = name.trim().charAt(0).toUpperCase()
  return (
    <Link to="/settings" className="me-dot tap" aria-label="You: account and settings" onClick={() => haptic()}>
      {letter ? <span className="me-letter">{letter}</span> : <span className="me-word">you</span>}
    </Link>
  )
}
