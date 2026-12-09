import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    // Read the DOM values, not only React state: password managers can autofill
    // the fields without firing the change event, which would send an empty
    // password and get "Invalid login credentials" for a correct password.
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') ?? form.email).trim()
    const password = String(data.get('password') ?? form.password)
    try {
      await login({ email, password })
      navigate(location.state?.from || '/app', { replace: true })
    } catch (err) {
      const message = String(err.message || '')
      setError(
        /invalid login credentials/i.test(message)
          ? 'Email or password is incorrect. Use “Forgot password?” to reset it, or create an account if you have none.'
          : message,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your prospecting workspace."
      footer={<p className="small muted">New to AGENT FOX? <Link to="/signup">Create an account</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        <label className="field">
          <span className="field-label">Work email</span>
          <input
            className="input"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="you@company.com"
          />
        </label>

        <label className="field">
          <span className="field-label">Password</span>
          <input
            className="input"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="••••••••"
          />
        </label>

        <div className="row between">
          <Link className="small link" to="/forgot">Forgot password?</Link>
        </div>

        <button className="btn btn-primary btn-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthShell>
  )
}
