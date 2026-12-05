import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

export default function Forgot() {
  const [email, setEmail] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      setResult(await api('/api/auth/forgot', { method: 'POST', body: { email } }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email on your account and we will prepare a reset link."
      footer={<p className="small muted">Remembered it? <Link to="/login">Back to sign in</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        {result ? (
          <div className="stack gap-12">
            <div className="alert alert-info"><Icon name="check" size={16} /> {result.message}</div>
            {result.delivery === 'pending_configuration' ? (
              <div className="alert alert-warn">
                <div>
                  <strong>Email delivery is pending configuration.</strong>
                  <p className="small">{result.deliveryNote}</p>
                  {result.resetUrl ? (
                    <p className="small">
                      Open your reset link: <Link className="link" to={result.resetUrl}>continue to reset password</Link>
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Work email</span>
              <input
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </label>
            <button className="btn btn-primary btn-full" disabled={busy}>
              {busy ? 'Preparing…' : 'Send reset link'}
            </button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
