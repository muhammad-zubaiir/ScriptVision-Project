import { useState } from 'react'
import Modal from '../common/Modal'
import Button from '../common/Button'
import Textarea from '../common/Textarea'

const pad = (n) => String(n).padStart(2, '0')

/**
 * Review edits change the description; the server invalidates its old prompt.
 */
function SceneEditForm({ scene, onClose, onSave, saving = false }) {
  const [form, setForm] = useState(() => ({ description: scene.description || '' }))
  const [error, setError] = useState(undefined)

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setError(undefined)
  }

  const submit = () => {
    if (!form.description.trim()) {
      setError('Scene description is required.')
      return
    }
    onSave({
      description: form.description.trim(),
    })
  }

  return (
    <Modal
      open={scene !== null}
      onClose={() => {
        if (!saving) onClose()
      }}
      title={scene ? `Edit Scene ${pad(scene.number)}` : 'Edit Scene'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} loadingText="Saving…">
            Save Changes
          </Button>
        </>
      }
    >
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <Textarea
          label="Scene Description"
          rows={5}
          maxLength={2000}
          value={form.description}
          onChange={setField('description')}
          error={error}
          className="mb-3"
        />
      </form>
    </Modal>
  )
}

export default function SceneEditModal(props) {
  return props.scene ? <SceneEditForm key={props.scene.id} {...props} /> : null
}
