import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'
import { WORLD_COUNTRIES } from '../lib/countries.js'

export default function Signup() {
  const { signup } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ fullName: '', email: '', company: '', country: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (!form.country) {
      setError('Select your country.')
      return
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }
    if (form.password !== form.confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await signup({
        fullName: form.fullName,
        email: form.email,
        company: form.company,
        country: form.country,
        password: form.password,
      })
      navigate('/app', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Free Base plan with 10 credits. No card required."
      footer={<p className="small muted">Already have an account? <Link to="/login">Sign in</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        <label className="field">
          <span className="field-label">Full name</span>
          <input className="input" required value={form.fullName} onChange={update('fullName')} placeholder="Amine Bensalem" />
        </label>

        <label className="field">
          <span className="field-label">Work email</span>
          <input className="input" type="email" autoComplete="email" required value={form.email} onChange={update('email')} placeholder="you@company.com" />
        </label>

        <div className="grid-2">
          <label className="field">
            <span className="field-label">Company <span className="muted">(optional)</span></span>
            <input className="input" value={form.company} onChange={update('company')} placeholder="Acme Ltd" />
          </label>
          <label className="field">
            <span className="field-label">Country</span>
            <select className="input" required value={form.country} onChange={update('country')}>
              <option value="">Select your country</option>
              {WORLD_COUNTRIES.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="small muted">
          Payment method depends on your country: bank transfer (RIB) in Algeria, card or PayPal elsewhere.
        </p>

        <label className="field">
          <span className="field-label">Password</span>
          <input className="input" type="password" autoComplete="new-password" required value={form.password} onChange={update('password')} placeholder="At least 8 characters" />
        </label>

        <label className="field">
          <span className="field-label">Confirm password</span>
          <input className="input" type="password" autoComplete="new-password" required value={form.confirm} onChange={update('confirm')} placeholder="Repeat your password" />
        </label>

        <button className="btn btn-primary btn-full" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="small muted">
          By creating an account you agree to use business data only from sources that permit the intended use.
        </p>
      </form>
    </AuthShell>
  )
}
