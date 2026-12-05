import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import { getApiBase, isDesktop, saveApiBase } from '../desktop.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [server, setServer] = useState(getApiBase())
  const [serverReady, setServerReady] = useState(Boolean(getApiBase()))

  const connectServer = async () => {
    if (!server.trim()) return
    await saveApiBase(server.trim())
    setServerReady(true)
  }

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(form)
      navigate(location.state?.from || '/app', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your prospecting workspace."
      footer={<p className="small muted">New to FindThem? <Link to="/signup">Create an account</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {isDesktop && !serverReady ? (
          <div className="alert alert-warn" style={{ display: 'block' }}>
            <strong>Connect to your workspace server</strong>
            <p className="small" style={{ margin: '2px 0 8px' }}>
              This desktop copy needs the address of the FindThem backend that holds your account and leads.
            </p>
            <input
              className="input"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              placeholder="https://api.your-company.com"
              spellCheck={false}
            />
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={connectServer} disabled={!server.trim()}>
              Save server
            </button>
          </div>
        ) : null}
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        <label className="field">
          <span className="field-label">Work email</span>
          <input
            className="input"
            type="email"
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

        <button className="btn btn-primary btn-full" disabled={busy || (isDesktop && !serverReady)}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthShell>
  )
}
