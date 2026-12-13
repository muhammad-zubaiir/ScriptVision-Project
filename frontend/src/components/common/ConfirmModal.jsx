import Modal from './Modal'
import Button from './Button'

/**
 * Ready-made confirmation dialog for destructive actions
 * (spec §31): "Delete this project?" / "Delete this scene?"
 */
function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  destructive = true,
  loading = false,
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            onClick={onConfirm}
            loading={loading}
            loadingText="Deleting…"
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="sv-small sv-text-muted mb-0">{message}</p>
    </Modal>
  )
}

export default ConfirmModal