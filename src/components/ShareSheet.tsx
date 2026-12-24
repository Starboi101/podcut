import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ShareAccess } from '../lib/types'
import { haptic } from '../lib/util'
import { useAccount } from '../lib/cloud'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

// The app's own share sheet: who can hear it, the link, downloads, and the
// phone's share menu as one option inside it.
export function ShareSheet({
  open,
  onClose,
  title,
  access,
  onAccess,
  link,
  previewTo,
  downloads,
  onDownloads,
  onSend,
  onDownload,
  onClip,
  onExport,
  privateSub = 'Only you',
  edit,
  onCopy,
}: {
  open: boolean
  onClose: () => void
  title: string
  access: ShareAccess
  onAccess: (a: ShareAccess) => void
  link: string
  previewTo: string
  downloads?: boolean
  onDownloads?: (on: boolean) => void
  onSend?: () => void
  onDownload?: () => void
  onClip?: () => void
  onExport?: () => void
  privateSub?: string
  // There's edit work not in a version yet: everything here saves it as v`next` first.
  edit?: { next: number; from: number; saving: boolean; onSkip: () => void }
  onCopy?: () => Promise<void>
}) {
  const online = !!useAccount().userId
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      /* clipboard blocked; the link is still shown */
    }
    haptic()
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
    // The link stays the same; make sure it plays the edit.
    await onCopy?.()
  }
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <h2>{title}</h2>
      {edit && (
        <div className="rise" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 14px', borderRadius: 14, background: 'var(--accent-soft)' }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, flexShrink: 0, borderRadius: 5, background: 'var(--accent)' }} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{edit.saving ? `Saving your edit as v${edit.next}…` : 'Shares your edit'}</span>
            <span className="muted" style={{ fontSize: 12 }}>
              {edit.saving ? 'Mixing every track into one file' : `Not saved yet, so it becomes v${edit.next} first. The link, clips and files all get the edited audio.`}
            </span>
          </span>
          {edit.saving ? (
            <span className="spinner" />
          ) : (
            <button onClick={edit.onSkip} style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-ink)', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
              Use v{edit.from}
            </button>
          )}
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', borderRadius: 14, background: 'var(--card)', overflow: 'hidden' }}>
        {(
          [
            ['private', 'Private', privateSub],
            ['link', 'Anyone with the link', 'No account needed to listen or leave notes'],
          ] as const
        ).map(([a, t, sub]) => (
          <button key={a} role="radio" aria-checked={access === a} onClick={() => onAccess(a)} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, textAlign: 'left', background: access === a ? '#E8E6E0' : 'transparent' }}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{t}</span>
              <span className="muted" style={{ fontSize: 12 }}>
                {sub}
              </span>
            </span>
            <span className={'radio' + (access === a ? ' on' : '')} aria-hidden="true" />
          </button>
        ))}
      </div>
      {access === 'link' && (
        <div className="rise" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="mono" style={{ padding: '12px 14px', borderRadius: 12, border: '1px dashed #CFCBC2', fontSize: 12.5, wordBreak: 'break-all' }}>
            {link}
          </div>
          <div className="row between">
            <span className="muted" style={{ fontSize: 12 }}>
              {online ? 'Anyone with the link can open it' : 'Sign in (you tab) so this opens for anyone'}
            </span>
            <Link to={previewTo} style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-ink)', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
              Preview as listener
            </Link>
          </div>
        </div>
      )}
      {onDownloads && (
        <button role="switch" aria-checked={!!downloads} onClick={() => onDownloads(!downloads)} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, borderRadius: 14, background: 'var(--card)', textAlign: 'left' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Allow downloads</span>
            <span className="muted" style={{ fontSize: 12 }}>
              Listeners can save the audio file
            </span>
          </span>
          <span className={'switch' + (downloads ? ' on' : '')} aria-hidden="true" />
        </button>
      )}
      {onClip && (
        <button onClick={onClip} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, borderRadius: 14, background: 'var(--accent-soft)', textAlign: 'left' }}>
          <span aria-hidden="true" style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
            </svg>
          </span>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Make a social clip</span>
            <span className="muted" style={{ fontSize: 12 }}>
              A short video for Instagram, TikTok and more
            </span>
          </span>
          <Icon name="chevron" size={16} />
        </button>
      )}
      {onExport && (
        <button onClick={onExport} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 56, borderRadius: 14, background: 'var(--card)', textAlign: 'left' }}>
          <span aria-hidden="true" style={{ width: 36, height: 36, flexShrink: 0, borderRadius: 10, background: 'var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--accent)', boxShadow: '0 0 0 4px rgba(232,84,42,.25)' }} />
          </span>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Export a finished file</span>
            <span className="muted" style={{ fontSize: 12 }}>
              Clean MP3 for podcast apps, or a video for YouTube
            </span>
          </span>
          <Icon name="chevron" size={16} />
        </button>
      )}
      {(onSend || onDownload) && (
        <div style={{ display: 'flex', flexDirection: 'column', borderRadius: 14, background: 'var(--card)', overflow: 'hidden' }}>
          {onSend && (
            <button onClick={onSend} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 54, textAlign: 'left' }}>
              <span style={{ width: 32, height: 32, borderRadius: 10, background: '#E4E2DC', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="share" size={16} />
              </span>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Send a copy</span>
                <span className="muted" style={{ fontSize: 12 }}>
                  Messages, Mail, AirDrop and more
                </span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
          )}
          {onDownload && (
            <button onClick={onDownload} className="row" style={{ gap: 12, padding: '10px 14px', minHeight: 54, textAlign: 'left', borderTop: onSend ? '1px solid var(--line)' : undefined }}>
              <span style={{ width: 32, height: 32, borderRadius: 10, background: '#E4E2DC', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'rotate(180deg)' }}>
                <Icon name="upload" size={16} />
              </span>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Save the audio file</span>
                <span className="muted" style={{ fontSize: 12 }}>
                  Download it to this device
                </span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
          )}
        </div>
      )}
      <button className="pill" onClick={copy} disabled={access === 'private'}>
        {copied ? (
          <span className="row" style={{ animation: 'rc-pop .4s var(--spring)' }}>
            <Icon name="check" size={16} stroke={2.6} />
            Copied
          </span>
        ) : (
          'Copy link'
        )}
      </button>
    </Sheet>
  )
}
