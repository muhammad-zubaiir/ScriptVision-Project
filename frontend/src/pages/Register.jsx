import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Input from '../components/common/Input'
import PasswordInput from '../components/common/PasswordInput'
import Button from '../components/common/Button'
import { useToast } from '../components/common/Toast'
import { register } from '../services/authService'

const BG_URL = 'https://picsum.photos/seed/sv-auth-mountain/1600/1000.jpg'

/**
 * Register — same scenic layout as Login (reference): intro line,
 * icon fields, SIGN UP pill, and login footer.
 */
function Register() {
  const navigate = useNavigate()
  const toast = useToast()

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirm: '',
  })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setErrors((current) => ({ ...current, [field]: undefined, form: undefined }))
  }

  const validate = () => {
    const next = {}
    if (!form.name.trim()) next.name = 'Full name is required.'
    else if (form.name.trim().length < 2) next.name = 'Please enter your full name.'
    if (!form.email.trim()) next.email = 'Email is required.'
    else if (!form.email.includes('@')) next.email = 'Please enter a valid email address.'
    if (!form.password) next.password = 'Password is required.'
    else if (form.password.length < 8) next.password = 'Password must be at least 8 characters.'
    if (!form.confirm) next.confirm = 'Please confirm your password.'
    else if (form.confirm !== form.password) next.confirm = 'Passwords do not match.'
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
      await register({ name: form.name.trim(), email: form.email.trim(), password: form.password })
      toast.success('Account created — welcome to ScriptVision!')
      navigate('/dashboard')
    } catch (error) {
      setErrors({ form: error.message || 'Something went wrong. Please try again.' })
    } finally {
      setSubmitting(false)
    }
  }


  return (
    <div className="sv-scenic-auth">
      <div className="sv-scenic-bg" style={{ backgroundImage: `url(${BG_URL})` }} aria-hidden="true"></div>

      <Link to="/" className="sv-scenic-back">
        <i className="bi bi-arrow-left" aria-hidden="true"></i>
        Home
      </Link>

      <div className="sv-scenic-panel">
        <p className="sv-scenic-intro">Need an account?</p>
        <h1 className="sv-scenic-title">Sign Up</h1>

        {errors.form && (
          <div className="sv-field-error sv-scenic-error mb-3" role="alert">
            <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
            <span>{errors.form}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="sv-scenic-fields">
            <Input
              id="register-name"
              placeholder="Full name"
              icon="bi-person"
              autoComplete="name"
              autoFocus
              value={form.name}
              onChange={setField('name')}
              error={errors.name}
            />

            <Input
              id="register-email"
              type="email"
              placeholder="Email address"
              icon="bi-envelope"
              autoComplete="email"
              value={form.email}
              onChange={setField('email')}
              error={errors.email}
            />

            <PasswordInput
              id="register-password"
              placeholder="Password"
              icon="bi-lock"
              autoComplete="new-password"
              value={form.password}
              onChange={setField('password')}
              error={errors.password}
            />

            <PasswordInput
              id="register-confirm"
              placeholder="Confirm password"
              icon="bi-lock-fill"
              autoComplete="new-password"
              value={form.confirm}
              onChange={setField('confirm')}
              error={errors.confirm}
            />
          </div>

          <Button
            type="submit"
            block
            loading={submitting}
            loadingText="Creating account…"
            className="sv-scenic-submit"
          >
            Sign Up
          </Button>
        </form>

        <p className="sv-scenic-footer mb-0">
          Already have an account? <Link to="/login">Login</Link>
        </p>
      </div>
    </div>
  )
}

export default Register
