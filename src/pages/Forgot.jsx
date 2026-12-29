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
      title="Réinitialisez votre mot de passe"
      subtitle="Entrez l'email de votre compte et nous préparerons un lien de réinitialisation."
      footer={<p className="small muted">Vous vous en souvenez ? <Link to="/login">Retour à la connexion</Link></p>}
    >
      <form className="stack gap-16" onSubmit={submit} noValidate>
        {error ? <div className="alert alert-error"><Icon name="alert" size={16} /> {error}</div> : null}

        {result ? (
          <div className="stack gap-12">
            <div className="alert alert-info"><Icon name="check" size={16} /> {result.message}</div>
            {result.delivery === 'pending_configuration' ? (
              <div className="alert alert-warn">
                <div>
                  <strong>L'envoi des emails est en attente de configuration.</strong>
                  <p className="small">{result.deliveryNote}</p>
                  {result.resetUrl ? (
                    <p className="small">
                      Ouvrez votre lien de réinitialisation : <Link className="link" to={result.resetUrl}>continuer la réinitialisation</Link>
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Email professionnel</span>
              <input
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vous@entreprise.com"
              />
            </label>
            <button className="btn btn-primary btn-full" disabled={busy}>
              {busy ? 'Préparation…' : 'Envoyer le lien de réinitialisation'}
            </button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
