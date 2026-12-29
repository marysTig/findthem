import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import AuthShell from './AuthShell.jsx'
import { Icon } from '../components.jsx'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    // Read the DOM values, not only React state: password managers can autofill
    // the fields without firing the change event, which would send an empty
    // password and get "Invalid login credentials" for a correct password.
    const data = new FormData(event.currentTarget)
    const email = String(data.get('email') ?? form.email).trim()
    const password = String(data.get('password') ?? form.password)
    try {
      await login({ email, password })
      navigate(location.state?.from || '/app', { replace: true })
    } catch (err) {
      const message = String(err.message || '')
      setError(
        /invalid login credentials/i.test(message)
          ? 'Email ou mot de passe incorrect. Utilisez « Mot de passe oublié ? » pour le réinitialiser, ou créez un compte si vous n’en avez pas.'
          : message,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      title="Bon retour"
      subtitle="Connectez-vous à votre espace de prospection."
      footer={<p className="small muted">Nouveau sur AGENT FOX ? <Link to="/signup">Créer un compte</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        <label className="field">
          <span className="field-label">Email professionnel</span>
          <input
            className="input"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="vous@entreprise.com"
          />
        </label>

        <label className="field">
          <span className="field-label">Mot de passe</span>
          <input
            className="input"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="••••••••"
          />
        </label>

        <div className="row between">
          <Link className="small link" to="/forgot">Mot de passe oublié ?</Link>
        </div>

        <button className="btn btn-primary btn-full" disabled={busy}>
          {busy ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </AuthShell>
  )
}
