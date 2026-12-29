import { useEffect, useState } from 'react'
import { api, fmtDate } from '../api.js'
import { useAuth } from '../auth.js'
import { Card, CardHeader, Icon, useToast } from '../components.jsx'
import { isDesktop, appVersion, checkUpdate, installUpdate, formatUpdateDate } from '../desktop.js'
import { readGooglePlacesKey, saveGooglePlacesKey } from '../lib/providers.js'
import { WORLD_COUNTRIES } from '../lib/countries.js'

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
    const result = await installUpdate(update.url, update.sha256)
    if (result?.ok) {
      setUpdate(null)
    } else {
      setUpdating(false)
      toast.push(result?.error || 'La mise à jour n’a pas pu démarrer.', 'error')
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
      toast.push(result?.configured ? 'Clé de recherche enregistrée sur cet ordinateur' : 'Clé de recherche supprimée', 'success')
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
      toast.push('Clé de recherche supprimée', 'success')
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
      toast.push('Profil mis à jour', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    if (passwords.newPassword !== passwords.confirm) {
      toast.push('Les nouveaux mots de passe ne correspondent pas', 'error')
      return
    }
    setBusy('password')
    try {
      await api('/api/profile/password', {
        method: 'POST',
        body: { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword },
      })
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' })
      toast.push('Mot de passe mis à jour', 'success')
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
          <span className="eyebrow">Compte</span>
          <h1>Votre profil</h1>
          <p className="muted">Informations personnelles, sécurité et session.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card>
          <CardHeader title="Informations personnelles" subtitle="Affichées dans votre espace de travail." />
          <form className="stack gap-16" onSubmit={saveProfile}>
            <label className="field">
              <span className="field-label">Nom complet</span>
              <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
            </label>
            <label className="field">
              <span className="field-label">Entreprise</span>
              <input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Pays</span>
              <select
                className="input"
                required
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              >
                <option value="">Choisissez votre pays</option>
                {WORLD_COUNTRIES.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <span className="small muted">Vous payez par carte (CIB / Edahabia) avec SlickPay.</span>
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input className="input" value={user?.email || ''} disabled />
              <span className="small muted">L'adresse email est liée au compte utilisé à l'inscription.</span>
            </label>
            <button className="btn btn-primary" disabled={busy === 'profile'}>
              {busy === 'profile' ? 'Enregistrement…' : 'Enregistrer les modifications'}
            </button>
          </form>
        </Card>

        <div className="stack gap-20">
          <Card>
            <CardHeader title="Compte" subtitle={user?.isAdmin ? 'Identifiants de l’espace de travail.' : 'Plan et identifiants de l’espace de travail.'} />
            <dl className="detail-grid single">
              {!user?.isAdmin ? (
                <div><dt>Plan</dt><dd>{session?.plan?.name} · {session?.plan?.status}</dd></div>
              ) : null}
              <div><dt>Crédits de prospects</dt><dd>{user?.creditsRemaining ?? 0} · 5 crédits par prospect</dd></div>
              <div><dt>Membre depuis</dt><dd>{fmtDate(user?.createdAt)}</dd></div>
              <div><dt>ID du compte</dt><dd className="mono">#{user?.id}</dd></div>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Mot de passe" subtitle="Utilisez au moins 8 caractères." />
            <form className="stack gap-16" onSubmit={changePassword}>
              <label className="field">
                <span className="field-label">Mot de passe actuel</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.currentPassword}
                  onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Nouveau mot de passe</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.newPassword}
                  onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Confirmer le nouveau mot de passe</span>
                <input
                  className="input"
                  type="password"
                  value={passwords.confirm}
                  onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                  required
                />
              </label>
              <button className="btn btn-secondary" disabled={busy === 'password'}>
                {busy === 'password' ? 'Mise à jour…' : 'Mettre à jour le mot de passe'}
              </button>
            </form>
          </Card>

          <Card>
            <CardHeader title="Moteur de recherche" subtitle="Votre propre clé API de recherche." />
            {isDesktop ? (
              <form className="stack gap-16" onSubmit={savePlacesKey}>
                <label className="field">
                  <span className="field-label">Clé API de recherche</span>
                  <input
                    className="input"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={places.saved ? '•••••••• enregistrée' : 'AIza…'}
                    value={places.draft}
                    onChange={(e) => setPlaces({ ...places, draft: e.target.value })}
                  />
                  <span className="small muted">
                    {places.saved
                      ? 'Une clé est enregistrée sur cet ordinateur. Collez une nouvelle clé pour la remplacer.'
                      : 'Sans clé, l’application utilise la recherche partagée.'}
                  </span>
                </label>
                <div className="row gap-8">
                  <button className="btn btn-primary" disabled={busy === 'places' || !places.draft.trim()}>
                    {busy === 'places' ? 'Enregistrement…' : 'Enregistrer la clé'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={removePlacesKey}
                    disabled={busy === 'places' || !places.saved}
                  >
                    Supprimer
                  </button>
                </div>
                <span className="small muted">
                  La clé est chiffrée avec votre compte système et reste sur cet ordinateur.
                </span>
              </form>
            ) : (
              <p className="small muted">Ouvrez l'application de bureau pour ajouter une clé API de recherche.</p>
            )}
          </Card>

          {/* Hidden while the app is up to date: only a real new version shows it. */}
          {update?.available ? (
            <Card className="update-card">
              <CardHeader title="Nouvelle version" subtitle={`Vous avez la v${update.current}.`} />
              <button className="btn btn-update" onClick={runUpdate} disabled={updating}>
                <span className="update-dot" aria-hidden="true" />
                {updating
                  ? 'Téléchargement de la mise à jour…'
                  : `Mettre à jour vers la v${update.latest}${formatUpdateDate(update.date) ? ` · ${formatUpdateDate(update.date)}` : ''}`}
              </button>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Session" subtitle="Déconnectez-vous de ce navigateur." />
            <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size={16} /> Se déconnecter</button>
          </Card>
        </div>
      </div>
    </div>
  )
}
