import { Link } from 'react-router-dom'

export default function Missing({ text = 'This episode is not on this phone.' }: { text?: string }) {
  return (
    <div className="frame">
      <div className="page" style={{ alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' }}>
        <p className="serif" style={{ fontSize: 22, margin: 0 }}>
          {text}
        </p>
        <Link to="/" className="pill tap">
          Go to the Library
        </Link>
      </div>
    </div>
  )
}
