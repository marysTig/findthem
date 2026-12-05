import { useEffect, useState } from 'react'
import { api, fmtDate, numberFmt } from '../api.js'
import { Card, CardHeader, Icon, Spinner, useToast } from '../components.jsx'
import { PlanCards } from './Pricing.jsx'

export default function Billing() {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busyPlan, setBusyPlan] = useState('')
  const [pending, setPending] = useState(null)

  useEffect(() => {
    api('/api/billing')
      .then(setData)
      .catch((err) => setError(err.message))
  }, [])

  const choose = async (planId) => {
    setBusyPlan(planId)
    setPending(null)
    try {
      const res = await api('/api/billing/checkout', { method: 'POST', body: { plan: planId } })
      toast.push(res.message || 'Checkout opened', 'info')
    } catch (err) {
      if (err.status === 503) {
        setPending(err.data || { message: err.message })
      } else {
        toast.push(err.message, 'error')
      }
    } finally {
      setBusyPlan('')
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <Spinner label="Loading your plan…" />

  const { plan, plans, credits, ledger, subscription, payment } = data

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Plan &amp; billing</h1>
          <p className="muted">Track credits, review usage and change your subscription.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card>
          <CardHeader title="Your plan" subtitle="Credits are consumed by live discovery runs only." />
          <div className="plan-summary">
            <div className="row between">
              <div>
                <strong className="plan-name">{plan.name}</strong>
                <p className="small muted">${plan.price}/month · {numberFmt(plan.credits)} credits included</p>
              </div>
              <span className={`pill ${plan.status === 'active' ? 'pill-green' : 'pill-amber'}`}>
                {plan.status === 'active' ? 'Active' : 'Trial'}
              </span>
            </div>
            <div className="stat-inline">
              <div><span className="muted small">Remaining credits</span><strong>{numberFmt(credits.remaining)}</strong></div>
              <div><span className="muted small">Included</span><strong>{numberFmt(credits.included)}</strong></div>
              <div><span className="muted small">Trial ends</span><strong>{subscription?.current_period_end ? fmtDate(subscription.current_period_end) : '—'}</strong></div>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, Math.max(0, (credits.remaining / Math.max(credits.included, 1)) * 100))}%` }} />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Payment provider" subtitle="Real billing only — no simulated payments." />
          <div className={`alert ${payment.configured ? 'alert-success' : 'alert-warn'}`}>
            <div>
              <strong>{payment.configured ? 'Connected' : 'Pending configuration'}</strong>
              <p className="small">{payment.note}</p>
              {!payment.configured ? (
                <p className="small muted">Required server variables: {payment.missing.join(', ')}</p>
              ) : null}
            </div>
          </div>
          {pending ? (
            <div className="alert alert-info">
              <div>
                <strong>{pending.message}</strong>
                {pending.requiredEnv?.length ? (
                  <p className="small muted">Set on the server: {pending.requiredEnv.join(', ')}</p>
                ) : null}
              </div>
            </div>
          ) : null}
        </Card>
      </div>

      <Card>
        <CardHeader title="Change plan" subtitle="Plan changes require a configured payment provider." />
        <PlanCards
          plans={plans}
          currentPlan={plan.id}
          onChoose={choose}
          busyPlan={busyPlan}
          payment={payment}
        />
      </Card>

      <Card>
        <CardHeader title="Credit usage" subtitle="Most recent ledger entries." />
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Reason</th><th className="num">Credits</th><th>Date</th></tr></thead>
            <tbody>
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td>{row.reason}</td>
                  <td className={`num ${row.delta < 0 ? 'neg' : 'pos'}`}>{row.delta > 0 ? `+${row.delta}` : row.delta}</td>
                  <td className="muted">{fmtDate(row.createdAt)}</td>
                </tr>
              ))}
              {!ledger.length ? <tr><td colSpan={3} className="muted">No usage recorded yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="small muted mt-12">
          <Icon name="shield" size={14} /> Credits never expire during a trial, and demo searches are always free.
        </p>
      </Card>
    </div>
  )
}
