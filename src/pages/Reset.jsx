import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../supabase.js'
import { Icon } from '../components.jsx'
import logo from '../logo.png'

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

function strengthOf(value) {
  let score = 0
  if (value.length >= 8) score += 1
  if (value.length >= 12) score += 1
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1
  if (/\d/.test(value)) score += 1
  if (/[^A-Za-z0-9]/.test(value)) score += 1
  return Math.min(4, score)
}

const STRENGTH_LABEL = ['Too short', 'Weak', 'Fair', 'Good', 'Strong']

export default function Reset() {
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking')
  const [note, setNote] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const strength = useMemo(() => strengthOf(password), [password])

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
    <div className="rp-page">
      <div className="rp-orb rp-orb-a" aria-hidden="true" />
      <div className="rp-orb rp-orb-b" aria-hidden="true" />

      <main className="rp-shell">
        <Link to="/" className="rp-brand">
          <span className="rp-logo"><img src={logo} alt="AGENT FOX" /></span>
          <span className="rp-brand-text">
            <strong>AGENT FOX</strong>
            <small>Find smarter. Grow faster.</small>
          </span>
        </Link>

        <section className="rp-card">
          <header className="rp-head">
            <span className="rp-badge"><Icon name="shield" size={13} /> Secure reset</span>
            <h1>Choose a new password</h1>
            <p>Your reset link is valid for one hour.</p>
          </header>

          {status === 'checking' ? (
            <div className="rp-state">
              <span className="rp-spinner" aria-hidden="true" />
              <p>Checking your reset link…</p>
            </div>
          ) : status === 'missing' ? (
            <div className="rp-state">
              <span className="rp-state-icon rp-warn"><Icon name="alert" size={20} /></span>
              <div>
                <strong>This link is not valid or has expired.</strong>
                {note ? <p className="rp-note">{note}</p> : null}
              </div>
              <Link className="rp-btn" to="/forgot">
                Request a new link
                <Icon name="arrow" size={16} />
              </Link>
            </div>
          ) : status === 'done' ? (
            <div className="rp-state">
              <span className="rp-state-icon rp-ok"><Icon name="check" size={20} /></span>
              <div>
                <strong>Password updated.</strong>
                <p className="rp-note">Redirecting to sign in…</p>
              </div>
            </div>
          ) : (
            <form className="rp-form" onSubmit={submit} noValidate>
              {error ? (
                <div className="rp-alert">
                  <Icon name="alert" size={15} />
                  <span>{error}</span>
                </div>
              ) : null}

              <label className="rp-field">
                <span className="rp-label">New password</span>
                <span className="rp-input">
                  <Icon name="shield" size={16} />
                  <input
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                  <button
                    type="button"
                    className="rp-toggle"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? 'Hide password' : 'Show password'}
                  >
                    {show ? 'Hide' : 'Show'}
                  </button>
                </span>
              </label>

              <div className="rp-strength" data-score={password ? strength : 0}>
                <span className="rp-meter">
                  {[1, 2, 3, 4].map((step) => (
                    <i key={step} className={strength >= step && password ? 'on' : ''} />
                  ))}
                </span>
                <small>{password ? STRENGTH_LABEL[strength] : 'Use 12+ characters with a number and a symbol.'}</small>
              </div>

              <label className="rp-field">
                <span className="rp-label">Confirm new password</span>
                <span className="rp-input">
                  <Icon name="check" size={16} />
                  <input
                    type={show ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Repeat the password"
                  />
                </span>
              </label>

              <button className="rp-btn" disabled={busy}>
                {busy ? 'Updating…' : 'Update password'}
                {busy ? null : <Icon name="arrow" size={16} />}
              </button>
            </form>
          )}

          <p className="rp-foot">
            <Link to="/login">Back to sign in</Link>
          </p>
        </section>

        <p className="rp-legal">Every record keeps its verification status. No record is invented.</p>
      </main>
    </div>
  )
}
