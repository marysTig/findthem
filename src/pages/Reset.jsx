import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../supabase.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

// The reset email links back here with a recovery token in the URL. Supabase
// reads that token on load (detectSessionInUrl) and opens a short session, so
// the page waits for the session, then updates the password. There is no
// "?token=" parameter to read.
function hashError() {
  if (typeof window === 'undefined') return ''
  const raw = window.location.hash.replace(/^#/, '')
  if (!raw) return ''
  const params = new URLSearchParams(raw)
  return params.get('error_description') || params.get('error') || ''
}

export default function Reset() {
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking')
  const [note, setNote] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const urlError = hashError()
    if (urlError) {
      setStatus('missing')
      setNote(urlError.replace(/\+/g, ' '))
      return undefined
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) setStatus('ready')
    })

    // Give the client a moment to read the token from the URL.
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return
      if (data?.session) setStatus('ready')
    })

    const timer = setTimeout(() => {
      if (!alive) return
      setStatus((prev) => (prev === 'ready' ? prev : 'missing'))
    }, 3000)

    return () => {
      alive = false
      clearTimeout(timer)
      listener?.subscription?.unsubscribe()
    }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      setStatus('done')
      await supabase.auth.signOut()
      setTimeout(() => navigate('/login', { replace: true }), 1800)
    } catch (err) {
      setError(String(err?.message || err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Your reset link is valid for one hour."
      footer={<p className="small muted"><Link to="/login">Back to sign in</Link></p>}
    >
      {status === 'checking' ? (
        <div className="alert alert-info"><Icon name="refresh" size={16} /> Checking your reset link…</div>
      ) : status === 'missing' ? (
        <div className="stack gap-12">
          <div className="alert alert-warn">
            <Icon name="alert" size={16} /> This reset link is not valid or has expired.
          </div>
          {note ? <p className="small muted">{note}</p> : null}
          <Link className="btn btn-primary btn-full" to="/forgot">Request a new link</Link>
        </div>
      ) : status === 'done' ? (
        <div className="alert alert-success"><Icon name="check" size={16} /> Password updated. Redirecting to sign in…</div>
      ) : (
        <form className="stack gap-16" onSubmit={submit} noValidate>
          {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}
          <label className="field">
            <span className="field-label">New password</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </label>
          <label className="field">
            <span className="field-label">Confirm new password</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          <button className="btn btn-primary btn-full" disabled={busy}>
            {busy ? 'Updating…' : 'Update password'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
