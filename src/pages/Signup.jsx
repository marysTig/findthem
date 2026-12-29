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
      setError('Choisissez votre pays.')
      return
    }
    if (form.password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.')
      return
    }
    if (form.password !== form.confirm) {
      setError('Les mots de passe ne correspondent pas.')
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
      title="Créez votre compte"
      subtitle="Plan de base gratuit avec 10 crédits. Aucune carte requise."
      footer={<p className="small muted">Vous avez déjà un compte ? <Link to="/login">Se connecter</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        <label className="field">
          <span className="field-label">Nom complet</span>
          <input className="input" required value={form.fullName} onChange={update('fullName')} placeholder="Amine Bensalem" />
        </label>

        <label className="field">
          <span className="field-label">Email professionnel</span>
          <input className="input" type="email" autoComplete="email" required value={form.email} onChange={update('email')} placeholder="vous@entreprise.com" />
        </label>

        <div className="grid-2">
          <label className="field">
            <span className="field-label">Entreprise <span className="muted">(facultatif)</span></span>
            <input className="input" value={form.company} onChange={update('company')} placeholder="Ma Société SARL" />
          </label>
          <label className="field">
            <span className="field-label">Pays</span>
            <select className="input" required value={form.country} onChange={update('country')}>
              <option value="">Choisissez votre pays</option>
              {WORLD_COUNTRIES.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="small muted">
          Le moyen de paiement dépend de votre pays : en Algérie, paiement par carte CIB ou Edahabia avec SlickPay.
        </p>

        <label className="field">
          <span className="field-label">Mot de passe</span>
          <input className="input" type="password" autoComplete="new-password" required value={form.password} onChange={update('password')} placeholder="Au moins 8 caractères" />
        </label>

        <label className="field">
          <span className="field-label">Confirmer le mot de passe</span>
          <input className="input" type="password" autoComplete="new-password" required value={form.confirm} onChange={update('confirm')} placeholder="Répétez votre mot de passe" />
        </label>

        <button className="btn btn-primary btn-full" disabled={busy}>
          {busy ? 'Création du compte…' : 'Créer un compte'}
        </button>
        <p className="small muted">
          En créant un compte, vous acceptez d'utiliser les données d'entreprises uniquement depuis des sources qui autorisent l'usage prévu.
        </p>
      </form>
    </AuthShell>
  )
}
