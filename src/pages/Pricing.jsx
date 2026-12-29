import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, numberFmt } from '../api.js'
import { useAuth } from '../auth.js'
import { Icon, Spinner } from '../components.jsx'
import logo from '../logo.png'
import { slickpayPlans } from '../lib/payments.js'

export function PlanCards({ plans, currentPlan, onChoose, busyPlan, payment, cta = 'Choisir' }) {
  return (
    <div className="plan-grid">
      {plans.map((plan) => {
        const current = currentPlan === plan.id
        return (
          <article key={plan.id} className={`plan-card ${current ? 'current' : ''}`}>
            {current ? <span className="plan-badge">Plan actuel</span> : null}
            <h3>{plan.name}</h3>
            <p className="muted small">{plan.tagline}</p>
            <div className="plan-price">
              <strong>{numberFmt(slickpayPlans[plan.id] || 0)}</strong>
              <span className="muted">DA / mois</span>
            </div>
            <ul className="plan-features">
              {plan.features.map((f) => (
                <li key={f}><Icon name="check" size={15} /> {f}</li>
              ))}
            </ul>
            {onChoose ? (
              <button
                className={`btn ${current ? 'btn-ghost' : 'btn-primary'} btn-full`}
                disabled={current || !!busyPlan || (payment ? !payment.configured : false)}
                onClick={() => onChoose(plan.id)}
                title={payment && !payment.configured ? 'Le paiement est en attente de configuration' : ''}
              >
                {current ? 'Votre plan' : busyPlan === plan.id ? 'Ouverture du paiement…' : `${cta} ${plan.name}`}
              </button>
            ) : (
              <Link className="btn btn-primary btn-full" to="/signup">Commencer avec {plan.name}</Link>
            )}
          </article>
        )
      })}
    </div>
  )
}

export default function Pricing({ publicPage = false }) {
  const { session } = useAuth()
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/api/meta').then(setMeta).catch((err) => setError(err.message))
  }, [])

  if (error) return <div className="alert alert-error">{error}</div>
  if (!meta) return <Spinner label="Chargement des plans…" />

  return (
    <div className={publicPage ? 'public-page' : 'page'}>
      <header className="public-head">
        <Link to={publicPage ? '/' : '/app'} className="brand">
          <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
          <span className="brand-text"><strong>AGENT FOX</strong><small>Cherchez mieux. Vendez plus vite.</small></span>
        </Link>
        <div className="row gap-8">
          {session?.user ? (
            <Link className="btn btn-secondary btn-sm" to="/app">Retour au tableau de bord</Link>
          ) : (
            <>
              <Link className="btn btn-ghost btn-sm" to="/login">Se connecter</Link>
              <Link className="btn btn-primary btn-sm" to="/signup">Créer un compte</Link>
            </>
          )}
        </div>
      </header>

      <section className="public-hero">
        <span className="eyebrow">Tarifs</span>
        <h1>Des plans qui suivent la croissance de votre prospection</h1>
        <p className="muted">
          Chaque prospect réel coûte 5 crédits. Les nouveaux comptes commencent sur le plan de base gratuit avec 10 crédits (2 prospects), sans carte.
        </p>
      </section>

      <PlanCards plans={meta.plans} currentPlan={session?.user?.plan} />

      <div className="alert alert-info public-note">
        <div>
          <strong>Paiement par carte avec SlickPay.</strong>
          <p className="small">
            Payez avec votre carte CIB ou Edahabia. Le montant est débité en dinars algériens (DA).
          </p>
        </div>
      </div>

      <section className="public-faq stack gap-12">
        <h2>Comment fonctionnent les crédits</h2>
        <p className="muted">
          Chaque fiche d'entreprise réelle renvoyée par une recherche coûte 5 crédits. Les fiches déjà enregistrées
          sont réutilisées sans frais quand elles réapparaissent. Les nouveaux comptes commencent avec 10 crédits,
          soit 2 prospects.
        </p>
        <h2>D'où viennent les données</h2>
        <p className="muted">
          AGENT FOX renvoie de vraies fiches d'entreprises. Le téléphone, l'email et le site apparaissent seulement
          quand l'entreprise les publie. Aucune fiche n'est inventée.
        </p>
      </section>
    </div>
  )
}
