import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, numberFmt } from '../api.js'
import { useAuth } from '../auth.js'
import { Icon, Spinner } from '../components.jsx'
import logo from '../logo.png'
import { slickpayPlans } from '../lib/payments.js'

export function PlanCards({ plans, currentPlan, onChoose, busyPlan, payment, cta = 'Choose' }) {
  return (
    <div className="plan-grid">
      {plans.map((plan) => {
        const current = currentPlan === plan.id
        return (
          <article key={plan.id} className={`plan-card ${current ? 'current' : ''}`}>
            {current ? <span className="plan-badge">Current plan</span> : null}
            <h3>{plan.name}</h3>
            <p className="muted small">{plan.tagline}</p>
            <div className="plan-price">
              <strong>{numberFmt(slickpayPlans[plan.id] || 0)}</strong>
              <span className="muted">DZD / month</span>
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
                title={payment && !payment.configured ? 'Billing is pending configuration' : ''}
              >
                {current ? 'Your plan' : busyPlan === plan.id ? 'Opening checkout…' : `${cta} ${plan.name}`}
              </button>
            ) : (
              <Link className="btn btn-primary btn-full" to="/signup">Start with {plan.name}</Link>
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
  if (!meta) return <Spinner label="Loading plans…" />

  return (
    <div className={publicPage ? 'public-page' : 'page'}>
      <header className="public-head">
        <Link to={publicPage ? '/' : '/app'} className="brand">
          <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
          <span className="brand-text"><strong>AGENT FOX</strong><small>Find smarter. Grow faster.</small></span>
        </Link>
        <div className="row gap-8">
          {session?.user ? (
            <Link className="btn btn-secondary btn-sm" to="/app">Back to dashboard</Link>
          ) : (
            <>
              <Link className="btn btn-ghost btn-sm" to="/login">Sign in</Link>
              <Link className="btn btn-primary btn-sm" to="/signup">Create account</Link>
            </>
          )}
        </div>
      </header>

      <section className="public-hero">
        <span className="eyebrow">Pricing</span>
        <h1>Plans that scale with your outbound motion</h1>
        <p className="muted">
          Every live lead costs 5 credits. New accounts start on the free Base plan with 10 credits (2 leads), no card required.
        </p>
      </section>

      <PlanCards plans={meta.plans} currentPlan={session?.user?.plan} />

      <div className="alert alert-info public-note">
        <div>
          <strong>Payment by card with SlickPay.</strong>
          <p className="small">
            Pay with your CIB or Edahabia card. The amount is charged in Algerian dinars (DZD).
          </p>
        </div>
      </div>

      <section className="public-faq stack gap-12">
        <h2>How credits work</h2>
        <p className="muted">
          Each live business record returned by a search costs 5 credits. Records that were already stored are
          re-used without an extra charge when they reappear. New accounts start with 10 credits, enough for 2 leads.
        </p>
        <h2>Where the data comes from</h2>
        <p className="muted">
          AGENT FOX returns real business records. Phone, email and website appear only when the business
          publishes them. No record is invented.
        </p>
      </section>
    </div>
  )
}
