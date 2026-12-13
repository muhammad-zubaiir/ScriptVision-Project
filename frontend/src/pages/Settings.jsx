import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PageHeader from '../components/layout/PageHeader'
import Input from '../components/common/Input'
import Button from '../components/common/Button'
import OptionCards from '../components/common/OptionCards'
import ConfirmModal from '../components/common/ConfirmModal'
import { useToast } from '../components/common/Toast'
import { RATIO_OPTIONS, STYLE_OPTIONS } from '../services/generationService'
import {
  deleteAccount,
  getCurrentUser,
  logout,
  updateProfile,
} from '../services/authService'
import { getSettings, updateSettings } from '../services/settingsService'



/**
 * Preferences, and Account Actions.
 */
function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
  const user = getCurrentUser()

  /* ---------- Account ---------- */
  const [profile, setProfile] = useState({ name: user.name, email: user.email })
  const [profileErrors, setProfileErrors] = useState({})
  const [savingProfile, setSavingProfile] = useState(false)

  /* ---------- Generation defaults + preferences ---------- */
  const [settings, setSettings] = useState(() => getSettings())

  /* ---------- Account actions ---------- */
  const [signingOut, setSigningOut] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)

  /* ---------- handlers ---------- */

  const setProfileField = (field) => (event) => {
    setProfile((current) => ({ ...current, [field]: event.target.value }))
    setProfileErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleProfileSave = async () => {
    const name = profile.name.trim()
    const email = profile.email.trim()
    const errors = {}
    if (!name) errors.name = 'Name is required.'
    if (!email.includes('@')) errors.email = 'Please enter a valid email address.'
    if (Object.keys(errors).length > 0) {
      setProfileErrors(errors)
      return
    }

    setSavingProfile(true)
    try {
      await updateProfile({ name, email })
      toast.success('Profile updated.')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setSavingProfile(false)
    }
  }


  const changeSetting = async (patch) => {
    try {
      setSettings(await updateSettings(patch))
    } catch (error) {
      toast.error(error.message || 'Could not save this preference.')
    }
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await logout()
      toast.success('Signed out.')
      navigate('/login')
    } finally {
      setSigningOut(false)
    }
  }

  const handleDeleteAccount = async () => {
    setDeletingAccount(true)
    try {
      await deleteAccount()
      setDeleteOpen(false)
      toast.success('Account deleted.')
      navigate('/login')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDeletingAccount(false)
    }
  }

  /* ---------- render ---------- */

  return (
    <div className="sv-settings">
      <PageHeader
        title="Settings"
        subtitle="Manage your account and workspace preferences."
      />

      {/* ---------- Account ---------- */}
      <section className="card p-4 mb-4">
        <h2 className="sv-section-title mb-1">Account</h2>
        <p className="sv-caption mb-4">
          Signed in with {user.provider === 'google' ? 'Google' : 'email'}.
        </p>

        <div className="row g-3">
          <div className="col-md-6">
            <Input
              label="Name"
              id="settings-name"
              value={profile.name}
              onChange={setProfileField('name')}
              error={profileErrors.name}
            />
          </div>
          <div className="col-md-6">
            <Input
              label="Email"
              id="settings-email"
              type="email"
              value={profile.email}
              onChange={setProfileField('email')}
              error={profileErrors.email}
            />
          </div>
        </div>

        <Button
          className="mt-4"
          onClick={handleProfileSave}
          loading={savingProfile}
          loadingText="Saving…"
        >
          Save Changes
        </Button>
      </section>


      {/* ---------- Generation Defaults ---------- */}
      <section className="card p-4 mb-4">
        <h2 className="sv-section-title mb-1">Generation Defaults</h2>
        <p className="sv-caption mb-4">Pre-selected every time you create a new project.</p>

        <OptionCards
          name="default-style"
          legend="Default Visual Style"
          options={STYLE_OPTIONS}
          value={settings.defaultStyle}
          onChange={(value) => changeSetting({ defaultStyle: value })}
          className="mb-4"
        />

        <OptionCards
          name="default-ratio"
          legend="Default Aspect Ratio"
          options={RATIO_OPTIONS}
          value={settings.defaultAspectRatio}
          onChange={(value) => changeSetting({ defaultAspectRatio: value })}
          columns={3}
          layout="col"
        />
      </section>

      {/* ---------- Preferences ---------- */}
      <section className="card p-4 mb-4">
        <h2 className="sv-section-title mb-4">Preferences</h2>

        <div className="sv-pref-row">
          <div>
            <p className="sv-small fw-semibold mb-1">Auto Save</p>
            <p className="sv-caption mb-0">
              Silently saves your script as a draft while you write.
            </p>
          </div>
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="pref-autosave"
              checked={settings.autoSave}
              onChange={(event) => changeSetting({ autoSave: event.target.checked })}
              aria-label="Auto Save"
            />
          </div>
        </div>

        <div className="sv-pref-row">
          <div>
            <p className="sv-small fw-semibold mb-1">Notifications</p>
            <p className="sv-caption mb-0">
              Alerts when generation finishes. Used once the backend is connected.
            </p>
          </div>
          <div className="form-check form-switch mb-0">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="pref-notifications"
              checked={settings.notifications}
              onChange={(event) => changeSetting({ notifications: event.target.checked })}
              aria-label="Notifications"
            />
          </div>
        </div>
      </section>

      {/* ---------- Account Actions ---------- */}
      <section className="card p-4">
        <h2 className="sv-section-title mb-4">Account Actions</h2>

        <Button
          variant="secondary"
          icon="bi-box-arrow-right"
          loading={signingOut}
          loadingText="Signing out…"
          onClick={handleSignOut}
        >
          Sign Out
        </Button>

        <div className="sv-danger-zone mt-4">
          <p className="sv-small fw-semibold mb-1">Delete Account</p>
          <p className="sv-caption mb-3">
            Permanently removes your account, projects, and settings.
          </p>
          <Button variant="destructive" icon="bi-trash" onClick={() => setDeleteOpen(true)}>
            Delete Account
          </Button>
        </div>
      </section>

      {/* ---------- Delete account confirmation ---------- */}
      <ConfirmModal
        open={deleteOpen}
        onClose={() => {
          if (!deletingAccount) setDeleteOpen(false)
        }}
        onConfirm={handleDeleteAccount}
        loading={deletingAccount}
        title="Delete your account?"
        message="This permanently removes your account, projects, and settings. This action cannot be undone."
        confirmLabel="Delete Account"
      />
    </div>
  )
}

export default Settings
