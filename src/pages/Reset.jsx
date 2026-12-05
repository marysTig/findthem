import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

export default function Reset() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token, password } })
      setDone(true)
      setTimeout(() => navigate('/login', { replace: true }), 1800)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={token ? 'Your reset link is valid for one hour.' : 'This page needs a valid reset link.'}
      footer={<p className="small muted"><Link to="/login">Back to sign in</Link></p>}
    >
      {!token ? (
        <div className="alert alert-warn">
          <Icon name="alert" size={16} /> No reset token found in the link. Request a new link from the forgot password page.
        </div>
      ) : done ? (
        <div className="alert alert-success"><Icon name="check" size={16} /> Password updated. Redirecting to sign in…</div>
      ) : (
        <form className="stack gap-16" onSubmit={submit} noValidate>
          {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}
          <label className="field">
            <span className="field-label">New password</span>
            <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
          </label>
          <label className="field">
            <span className="field-label">Confirm new password</span>
            <input className="input" type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          <button className="btn btn-primary btn-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
        </form>
      )}
    </AuthShell>
  )
}
