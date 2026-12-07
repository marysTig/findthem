import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.js'
import { Icon, Spinner } from '../components.jsx'
import logo from '../logo.png'

export function PlanCards({ plans, currentPlan, onChoose, busyPlan, payment }) {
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
              <strong>${plan.price}</strong>
              <span className="muted">/month</span>
            </div>
            <ul className="plan-features">
              {plan.features.map((f) => (
                <li key={f}><Icon name="check" size={15} /> {f}</li>
              ))}
            </ul>
            {onChoose ? (
              <button
                className={`btn ${current ? 'btn-ghost' : 'btn-primary'} btn-full`}
                disabled={current || !!busyPlan || !payment?.configured}
                onClick={() => onChoose(plan.id)}
                title={!payment?.configured ? 'Billing is pending configuration' : ''}
              >
                {current ? 'Your plan' : busyPlan === plan.id ? 'Opening checkout…' : `Choose ${plan.name}`}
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
          Lead credits are consumed only by live discovery runs — demo records are always free and clearly labelled.
        </p>
      </section>

      <PlanCards plans={meta.plans} currentPlan={session?.user?.plan} />

      {!meta.payment.configured ? (
        <div className="alert alert-warn public-note">
          <div>
            <strong>Billing is pending configuration.</strong>
            <p className="small">{meta.payment.note}</p>
            <p className="small muted">Required server variables: {meta.payment.missing.join(', ')}</p>
          </div>
        </div>
      ) : null}

      <section className="public-faq stack gap-12">
        <h2>How credits work</h2>
        <p className="muted">
          One credit is charged per live business record returned by a search. Records that were already stored are
          re-used without an extra charge when they reappear. Demo mode never consumes credits.
        </p>
        <h2>Where the data comes from</h2>
        <p className="muted">
          AGENT FOX queries a modular provider layer. The default live source is OpenStreetMap (© OpenStreetMap
          contributors, ODbL), exported with attribution. Additional licensed providers can be plugged in without
          changing the product. Google Maps scraping is deliberately not supported.
        </p>
      </section>
    </div>
  )
}
