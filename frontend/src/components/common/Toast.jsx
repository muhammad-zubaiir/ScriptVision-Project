import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'

/**
 * Toast system — spec §28/29 messages ("Scene regenerated
 * successfully.", "Image downloaded successfully.").
 *
 * Usage anywhere in the app:
 *   const toast = useToast()
 *   toast.success('Image downloaded successfully.')
 *   toast.error('Something went wrong.')
 *
 * Toasts stack bottom-right, auto-dismiss after 4s (pass
 * { duration: 0 } to keep one until dismissed).
 */
const ToastContext = createContext(null)

const VARIANT_STYLES = {
  success: { icon: 'bi-check-circle-fill', className: 'sv-toast-success' },
  error: { icon: 'bi-exclamation-triangle-fill', className: 'sv-toast-error' },
  warning: { icon: 'bi-exclamation-circle-fill', className: 'sv-toast-warning' },
  info: { icon: 'bi-info-circle-fill', className: 'sv-toast-info' },
}

let nextToastId = 1

function ToastItem({ toast, onDismiss }) {
  const config = VARIANT_STYLES[toast.variant] || VARIANT_STYLES.info

  return (
    <div className={`sv-toast ${config.className}`} role="status">
      <i className={`bi ${config.icon} sv-toast-icon`} aria-hidden="true"></i>
      <div className="sv-toast-content">
        {toast.title && <p className="sv-toast-title mb-0">{toast.title}</p>}
        <p className="sv-toast-message mb-0">{toast.message}</p>
      </div>
      <button
        type="button"
        className="sv-toast-close"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
      >
        <i className="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    </div>
  )
}

function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const show = useCallback(
    (message, { variant = 'info', title, duration = 4000 } = {}) => {
      const id = nextToastId++
      setToasts((current) => [...current, { id, message, title, variant }])
      if (duration > 0) {
        setTimeout(() => dismiss(id), duration)
      }
    },
    [dismiss],
  )

  const api = useMemo(
    () => ({
      show,
      dismiss,
      success: (message, options) => show(message, { ...options, variant: 'success' }),
      error: (message, options) => show(message, { ...options, variant: 'error' }),
      warning: (message, options) => show(message, { ...options, variant: 'warning' }),
      info: (message, options) => show(message, { ...options, variant: 'info' }),
    }),
    [show, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="sv-toast-region" aria-live="polite">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used inside <ToastProvider>')
  }
  return context
}

// The hook and provider intentionally share one context; changes reload consumers.
// eslint-disable-next-line react-refresh/only-export-components
export { ToastProvider, useToast }
