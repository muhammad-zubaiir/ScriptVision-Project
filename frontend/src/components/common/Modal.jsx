import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

/**
 * Dialog built on Bootstrap's modal classes, fully controlled by
 * React (open prop) and rendered through a portal so it escapes
 * any layout container. Escape and backdrop-click close it, body
 * scroll is locked while open, focus moves into the dialog.
 */
function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const titleId = useId()
  const dialogRef = useRef(null)

  // Escape to close + lock body scroll while open
  useEffect(() => {
    if (!open) return undefined

    const handleKey = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleKey)

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

  // Move focus into the dialog when it opens
  useEffect(() => {
    if (open) dialogRef.current?.focus()
  }, [open])

  if (!open) return null

  const sizeClass = size === 'lg' ? ' modal-lg' : size === 'sm' ? ' modal-sm' : ''

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) onClose?.()
  }

  return createPortal(
    <>
      <div className="sv-modal-backdrop" />
      <div
        className="modal sv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        onClick={handleBackdropClick}
      >
        <div
          className={`modal-dialog${sizeClass}`}
          ref={dialogRef}
          tabIndex={-1}
        >
          <div className="modal-content">
            {title && (
              <div className="modal-header">
                <h2 className="modal-title sv-section-title" id={titleId}>
                  {title}
                </h2>
                <button
                  type="button"
                  className="btn-close"
                  onClick={onClose}
                  aria-label="Close dialog"
                ></button>
              </div>
            )}
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </div>
        </div>
      </div>
    </>,
    document.body,
  )
}

export default Modal