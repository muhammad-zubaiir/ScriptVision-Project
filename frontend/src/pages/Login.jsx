import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Input from '../components/common/Input'
import PasswordInput from '../components/common/PasswordInput'
import Button from '../components/common/Button'
import { useToast } from '../components/common/Toast'
import { login } from '../services/authService'

const REMEMBER_KEY = 'scriptvision:remembered-username'

const BG_URL = 'https://picsum.photos/seed/sv-auth-mountain/1600/1000.jpg'

function rememberedUsername() {
  try {
    return localStorage.getItem(REMEMBER_KEY) || ''
  } catch {
    return ''
  }
}

/**
 * Login — full-bleed scenic background (reference layout):
 * scrim panel, icon fields, remember/forgot row, SIGN IN pill,
 * and standard email/password authentication.
 */
function Login() {
  const navigate = useNavigate()
  const toast = useToast()

  const [form, setForm] = useState(() => ({ username: rememberedUsername(), password: '' }))
  const [errors, setErrors] = useState({})
  const [remember, setRemember] = useState(() => Boolean(rememberedUsername()))
  const [submitting, setSubmitting] = useState(false)

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
  }

  const validate = () => {
    const next = {}
    if (!form.username.trim()) next.username = 'Username is required.'
    if (!form.password) next.password = 'Password is required.'
    else if (form.password.length < 8) {
      next.password = 'Password must be at least 8 characters.'
    }
    return next
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const next = validate()
    if (Object.keys(next).length > 0) {
      setErrors(next)
      return
    }

    setSubmitting(true)
    try {
      await login({ email: form.username.trim(), password: form.password })
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, form.username.trim())
        else localStorage.removeItem(REMEMBER_KEY)
      } catch {
        /* ignore */
      }
      toast.success('Welcome back!')
      navigate('/dashboard')
    } catch (error) {
      setErrors({ form: error.message || 'Something went wrong. Please try again.' })
    } finally {
      setSubmitting(false)
    }
  }


  return (
    <div className="sv-scenic-auth">
      {/* Full-bleed background image + scrim (decorative) */}
      <div className="sv-scenic-bg" style={{ backgroundImage: `url(${BG_URL})` }} aria-hidden="true"></div>

      <Link to="/" className="sv-scenic-back">
        <i className="bi bi-arrow-left" aria-hidden="true"></i>
        Home
      </Link>

      <div className="sv-scenic-panel">
        <p className="sv-scenic-intro">Have an account?</p>
        <h1 className="sv-scenic-title">Login</h1>

        {errors.form && (
          <div className="sv-field-error sv-scenic-error mb-3" role="alert">
            <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
            <span>{errors.form}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="sv-scenic-fields">
            <Input
              id="login-username"
              placeholder="Email address"
              icon="bi-person"
              autoComplete="email"
              autoFocus
              value={form.username}
              onChange={setField('username')}
              error={errors.username}
            />

            <PasswordInput
              id="login-password"
              placeholder="Password"
              icon="bi-lock"
              autoComplete="current-password"
              value={form.password}
              onChange={setField('password')}
              error={errors.password}
            />
          </div>

          <div className="sv-scenic-row">
            <div className="form-check mb-0">
              <input
                className="form-check-input"
                type="checkbox"
                id="login-remember"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <label className="form-check-label" htmlFor="login-remember">
                Remember Me
              </label>
            </div>

            <button
              type="button"
              className="sv-scenic-link"
              onClick={() => toast.info('Password reset will be handled by the backend.')}
            >
              Forgot Password
            </button>
          </div>

          <Button
            type="submit"
            block
            loading={submitting}
            loadingText="Signing in…"
            className="sv-scenic-submit"
          >
            Sign In
          </Button>
        </form>

        <p className="sv-scenic-footer mb-0">
          Don&apos;t have an account? <Link to="/register">Sign up</Link>
        </p>
      </div>
    </div>
  )
}

export default Login
