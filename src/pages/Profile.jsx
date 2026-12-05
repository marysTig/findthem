import { useEffect, useState } from 'react'
import { api, fmtDate } from '../api.js'
import { useAuth } from '../auth.js'
import { Card, CardHeader, Icon, useToast } from '../components.jsx'

export default function Profile() {
  const { session, refresh, logout } = useAuth()
  const toast = useToast()
  const user = session?.user
  const [form, setForm] = useState({ fullName: '', company: '', country: '' })
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (user) setForm({ fullName: user.fullName || '', company: user.company || '', country: user.country || '' })
  }, [user])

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
              <input className="input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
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
            <CardHeader title="Account" subtitle="Plan and workspace identifiers." />
            <dl className="detail-grid single">
              <div><dt>Plan</dt><dd>{session?.plan?.name} · {session?.plan?.status}</dd></div>
              <div><dt>Lead credits</dt><dd>{user?.creditsRemaining ?? 0}</dd></div>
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
            <CardHeader title="Session" subtitle="Sign out of this browser." />
            <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size={16} /> Log out</button>
          </Card>
        </div>
      </div>
    </div>
  )
}
