import Button from './Button'

const VARIANTS = {
  info: { icon: 'bi-info-circle-fill', className: 'sv-alert-info' },
  success: { icon: 'bi-check-circle-fill', className: 'sv-alert-success' },
  warning: { icon: 'bi-exclamation-triangle-fill', className: 'sv-alert-warning' },
  error: { icon: 'bi-exclamation-octagon-fill', className: 'sv-alert-error' },
}

/**
 * Inline status message (spec §33). Errors/warnings use
 * role="alert" so screen readers announce them immediately.
 * Optional action button, e.g. "Try Again" / "Retry".
 */
function Alert({
  variant = 'info',
  icon,
  title,
  children,
  actionLabel,
  onAction,
  className = '',
}) {
  const config = VARIANTS[variant] || VARIANTS.info
  const role = variant === 'error' || variant === 'warning' ? 'alert' : 'status'

  return (
    <div className={`sv-alert ${config.className}${className ? ` ${className}` : ''}`} role={role}>
      <i className={`bi ${icon || config.icon} sv-alert-icon`} aria-hidden="true"></i>
      <div className="flex-grow-1">
        {title && <p className="sv-alert-title mb-1">{title}</p>}
        {children && <div className="sv-alert-message">{children}</div>}
        {actionLabel && onAction && (
          <Button size="sm" variant="ghost" className="mt-2" onClick={onAction}>
            {actionLabel}
          </Button>
        )}
      </div>
    </div>
  )
}

export default Alert
