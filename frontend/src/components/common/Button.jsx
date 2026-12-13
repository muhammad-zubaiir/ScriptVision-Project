import { useEffect, useState } from 'react'
import { createActionFeedback, pendingFeedback } from '../../services/pendingFeedback'

/**
 * ScriptVision Button — spec §15.
 *
 * Variants:
 *   primary     filled accent   (Generate Story, Save Changes…)
 *   secondary   quiet outline   (Save Draft, Cancel, Back)
 *   ghost       borderless      (Edit, View, More)
 *   destructive red             (Delete Project, Delete Scene)
 *
 * Loading: pass `loading` → shows a spinner, disables the button
 * and swaps the label to `loadingText` when provided.
 */
const VARIANT_CLASSES = {
  primary: 'btn-primary',
  secondary: 'btn-outline-secondary',
  ghost: 'sv-btn-ghost',
  destructive: 'btn-danger',
}

const SIZE_CLASSES = {
  sm: 'btn-sm',
  md: '',
  lg: 'btn-lg',
}

function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  icon,
  loading = false,
  loadingText,
  disabled = false,
  block = false,
  className = '',
  children,
  onClick,
  ...rest
}) {
  const [pending, setPending] = useState(false)
  const [action] = useState(() => createActionFeedback({ onPending: setPending }))
  useEffect(() => () => action.cancel(), [action])
  useEffect(() => loading ? pendingFeedback.begin() : undefined, [loading])
  const busy = loading || pending
  const handleClick = (event) => {
    if (disabled || loading || action.isPending()) { event.preventDefault(); return }
    return action.run(() => onClick?.(event))
  }
  const classes = [
    'btn',
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
    SIZE_CLASSES[size],
    block ? 'w-100' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const label = busy && loadingText ? loadingText : children

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={handleClick}
      {...rest}
    >
      {busy && (
        <span
          className="spinner-border spinner-border-sm me-2"
          role="status"
          aria-hidden="true"
        />
      )}
      {!busy && icon && (
        <i className={`bi ${icon} me-2`} aria-hidden="true"></i>
      )}
      {label}
    </button>
  )
}

export default Button
