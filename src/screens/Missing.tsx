import { Link } from 'react-router-dom'

export default function Missing({ text = 'This episode is not on this phone.', detail }: { text?: string; detail?: string }) {
  return (
    <div className="frame">
      <div className="page" style={{ alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' }}>
        <p className="serif" style={{ fontSize: 22, margin: 0 }}>
          {text}
        </p>
        {detail && (
          <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, maxWidth: 340 }}>
            {detail}
          </p>
        )}
        <Link to="/" className="pill tap">
          Go to the Library
        </Link>
      </div>
    </div>
  )
}
