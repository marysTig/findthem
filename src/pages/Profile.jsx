import { useEffect, useState } from 'react'
import { api, fmtDate } from '../api.js'
import { useAuth } from '../auth.js'
import { Card, CardHeader, Icon, useToast } from '../components.jsx'
import { isDesktop, appVersion, checkUpdate, installUpdate, formatUpdateDate } from '../desktop.js'
import { readGooglePlacesKey, saveGooglePlacesKey } from '../lib/providers.js'
import { WORLD_COUNTRIES } from '../lib/countries.js'
import { BANK_TRANSFER, paymentMethodFor } from '../lib/payments.js'

export default function Profile() {
  const { session, refresh, logout } = useAuth()
  const toast = useToast()
  const user = session?.user
  const [form, setForm] = useState({ fullName: '', company: '', country: '' })
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [places, setPlaces] = useState({ saved: false, draft: '' })
  const [update, setUpdate] = useState(null)
  const [updating, setUpdating] = useState(false)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (user) setForm({ fullName: user.fullName || '', company: user.company || '', country: user.country || '' })
  }, [user])

  useEffect(() => {
    if (!isDesktop) return
    checkUpdate().then((info) => setUpdate(info)).catch(() => {})
  }, [])

  const runUpdate = async () => {
    if (!update?.url) return
    setUpdating(true)
    const result = await installUpdate(update.url)
    if (result?.ok) {
      setUpdate(null)
    } else {
      setUpdating(false)
      toast.push(result?.error || 'The update could not start.', 'error')
    }
  }

  useEffect(() => {
    if (!isDesktop) return
    readGooglePlacesKey()
      .then((key) => setPlaces({ saved: Boolean(key), draft: '' }))
      .catch(() => setPlaces({ saved: false, draft: '' }))
  }, [])

  const savePlacesKey = async (event) => {
    event.preventDefault()
    setBusy('places')
    try {
      const result = await saveGooglePlacesKey(places.draft)
      setPlaces({ saved: Boolean(result?.configured), draft: '' })
      toast.push(result?.configured ? 'Search key saved on this computer' : 'Search key removed', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const removePlacesKey = async () => {
    setBusy('places')
    try {
      await saveGooglePlacesKey('')
      setPlaces({ saved: false, draft: '' })
      toast.push('Search key removed', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const saveProfile = async (event) => {
    event.preventDefault()
    setBusy('profile')
    try {
      await api('/api/profile', { method: 'PATCH', body: form })
      await refresh()
      toast.push('Profile updated', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    if (passwords.newPassword !== passwords.confirm) {
      toast.push('New passwords do not match', 'error')
      return
    }
    setBusy('password')
    try {
      await api('/api/profile/password', {
        method: 'POST',
        body: { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword },
      })
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' })
      toast.push('Password updated', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Your profile</h1>
          <p className="muted">Personal details, security and session.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card>
          <CardHeader title="Personal information" subtitle="Shown across your workspace." />
          <form className="stack gap-16" onSubmit={saveProfile}>
            <label className="field">
              <span className="field-label">Full name</span>
              <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
            </label>
            <label className="field">
              <span className="field-label">Company</span>
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Country</span>
              <select
                className="input"
                required
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              >
                <option value="">Select your country</option>
                {WORLD_COUNTRIES.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <span className="small muted">
                {paymentMethodFor(form.country) === BANK_TRANSFER
                  ? 'You pay by bank transfer (RIB).'
                  : 'You pay by card or PayPal.'}
              </span>
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input className="input" value={user?.email || ''} disabled />
              <span className="small muted">Email addresses are fixed to the account used at signup.</span>
            </label>
            <button className="btn btn-primary" disabled={busy === 'profile'}>
              {busy === 'profile' ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        </Card>

        <div className="stack gap-20">
          <Card>
            <CardHeader title="Account" subtitle={user?.isAdmin ? 'Workspace identifiers.' : 'Plan and workspace identifiers.'} />
            <dl className="detail-grid single">
              {!user?.isAdmin ? (
                <div><dt>Plan</dt><dd>{session?.plan?.name} · {session?.plan?.status}</dd></div>
              ) : null}
              <div><dt>Lead credits</dt><dd>{user?.creditsRemaining ?? 0} · 5 credits per lead</dd></div>
              <div><dt>Member since</dt><dd>{fmtDate(user?.createdAt)}</dd></div>
              <div><dt>Account ID</dt><dd className="mono">#{user?.id}</dd></div>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Password" subtitle="Use at least 8 characters." />
            <form className="stack gap-16" onSubmit={changePassword}>
              <label className="field">
                <span className="field-label">Current password</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.currentPassword}
                  onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">New password</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.newPassword}
                  onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Confirm new password</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.confirm}
                  onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                  required
                />
              </label>
              <button className="btn btn-secondary" disabled={busy === 'password'}>
                {busy === 'password' ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </Card>

          <Card>
            <CardHeader title="Search engine" subtitle="Your own search API key." />
            {isDesktop ? (
              <form className="stack gap-16" onSubmit={savePlacesKey}>
                <label className="field">
                  <span className="field-label">Search API key</span>
                  <input
                    className="input"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={places.saved ? '•••••••• saved' : 'AIza…'}
                    value={places.draft}
                    onChange={(e) => setPlaces({ ...places, draft: e.target.value })}
                  />
                  <span className="small muted">
                    {places.saved
                      ? 'A key is saved on this computer. Paste a new one to replace it.'
                      : 'Without a key, the app uses the shared live search.'}
                  </span>
                </label>
                <div className="row gap-8">
                  <button className="btn btn-primary" disabled={busy === 'places' || !places.draft.trim()}>
                    {busy === 'places' ? 'Saving…' : 'Save key'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={removePlacesKey}
                    disabled={busy === 'places' || !places.saved}
                  >
                    Remove
                  </button>
                </div>
                <span className="small muted">
                  The key is encrypted with your OS account and stays on this computer.
                </span>
              </form>
            ) : (
              <p className="small muted">Open the desktop app to add a search API key.</p>
            )}
          </Card>

          {/* Hidden while the app is up to date: only a real new version shows it. */}
          {update?.available ? (
            <Card className="update-card">
              <CardHeader title="New version" subtitle={`You have v${update.current}.`} />
              <button className="btn btn-update" onClick={runUpdate} disabled={updating}>
                <span className="update-dot" aria-hidden="true" />
                {updating
                  ? 'Downloading update…'
                  : `Update to v${update.latest}${formatUpdateDate(update.date) ? ` · ${formatUpdateDate(update.date)}` : ''}`}
              </button>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Session" subtitle="Sign out of this browser." />
            <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size={16} /> Log out</button>
          </Card>
        </div>
      </div>
    </div>
  )
}
