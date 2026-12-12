import { useCallback, useRef, useState } from 'react'

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; k: number } | null>(null)
  const t = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((text: string) => {
    setMsg({ text, k: Date.now() })
    clearTimeout(t.current)
    t.current = setTimeout(() => setMsg(null), 2900)
  }, [])
  const node = msg ? (
    <div key={msg.k} className="toast" role="status">
      {msg.text}
    </div>
  ) : null
  return [node, show] as const
}
