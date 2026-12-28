import { useEffect, useState } from 'react'
import { api, fmtDate, numberFmt } from '../api.js'
import { Card, CardHeader, Icon, Spinner, useToast } from '../components.jsx'
import { PlanCards } from './Pricing.jsx'
import { useAuth } from '../auth.js'
import { slickpayPlans, startSlickPayCheckout, verifySlickPayPayment } from '../lib/payments.js'

export default function Billing() {
  const toast = useToast()
  const { refresh } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busyPlan, setBusyPlan] = useState('')
  const [verifying, setVerifying] = useState(false)

  const load = () =>
    api('/api/billing')
      .then(setData)
      .catch((err) => setError(err.message))

  useEffect(() => {
    load()
  }, [])

  // Back from the SlickPay payment page: check the invoice with the server.
  // The server also receives a webhook, so the plan is applied only once.
  useEffect(() => {
    const rawSearch = window.location.search || ''
    const params = new URLSearchParams(rawSearch)
    const idFromRaw = rawSearch.match(/invoice_id(?:=|%3D)([A-Za-z0-9_-]+)/i)
    const invoiceId = params.get('invoice_id') || params.get('invoiceId') || (idFromRaw ? idFromRaw[1] : '')
    const isReturn = rawSearch.includes('slickpay=return') || Boolean(invoiceId)
    if (!isReturn) return
    window.history.replaceState({}, '', '/app/billing')
    setVerifying(true)
    verifySlickPayPayment({ invoiceId })
      .then((res) => {
        if (res?.paid) {
          toast.push(`Payment received. Your ${res.plan} plan is active.`, 'success')
          refresh().catch(() => {})
          load()
        } else {
          toast.push('Payment not confirmed yet. If you paid, reload this page in a moment.', 'error')
          load()
        }
      })
      .catch((err) => toast.push(err.message, 'error'))
      .finally(() => setVerifying(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const choose = async (planId) => {
    setBusyPlan(planId)
    try {
      await startSlickPayCheckout({ planId })
    } catch (err) {
      toast.push(err.message, 'error')
      setBusyPlan('')
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <Spinner label="Loading your plan…" />

  const { plan, plans, credits, ledger, subscription } = data
  const paidPlans = plans.filter((p) => p.id !== 'basic')

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Plan &amp; billing</h1>
          <p className="muted">Track credits, review usage and change your subscription.</p>
        </div>
      </header>

      {verifying ? (
        <div className="alert alert-info">
          <div>
            <strong>Checking your payment…</strong>
            <p className="small">We ask SlickPay to confirm the invoice. This takes a few seconds.</p>
          </div>
        </div>
      ) : null}

      <div className="grid-2">
        <Card>
          <CardHeader title="Your plan" subtitle="Credits are consumed by live discovery runs only." />
          <div className="plan-summary">
            <div className="row between">
              <div>
                <strong className="plan-name">{plan.name}</strong>
                <p className="small muted">
                  {plan.id === 'basic'
                    ? `Free base plan · ${numberFmt(plan.credits)} credits included`
                    : `${numberFmt(slickpayPlans[plan.id] || 0)} DZD / month · ${numberFmt(plan.credits)} credits included`}
                </p>
              </div>
              <span className={`pill ${plan.status === 'active' ? 'pill-green' : 'pill-amber'}`}>
                {plan.status === 'active' ? 'Active' : 'Trial'}
              </span>
            </div>
            <div className="stat-inline">
              <div><span className="muted small">Remaining credits</span><strong>{numberFmt(credits.remaining)}</strong></div>
              <div><span className="muted small">Included</span><strong>{numberFmt(credits.included)}</strong></div>
              <div><span className="muted small">{plan.id === 'basic' ? 'Plan expires' : plan.status === 'active' ? 'Period ends' : 'Trial ends'}</span><strong>{plan.id === 'basic' ? 'Never' : subscription?.current_period_end ? fmtDate(subscription.current_period_end) : '—'}</strong></div>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, Math.max(0, (credits.remaining / Math.max(credits.included, 1)) * 100))}%` }} />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Payment method" subtitle="Card payment with SlickPay." />
          <div className="alert alert-success">
            <div>
              <strong>Pay with your CIB or Edahabia card</strong>
              <p className="small">
                SlickPay handles the payment on its secure page. The amount is charged in Algerian dinars
                (DZD). Your plan starts as soon as SlickPay confirms the payment.
              </p>
            </div>
          </div>
          <dl className="detail-grid single mt-12">
            {paidPlans.map((p) => (
              <div key={p.id}>
                <dt>{p.name}</dt>
                <dd>{numberFmt(slickpayPlans[p.id] || 0)} DZD / month</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card>
        <CardHeader title="Change plan" subtitle="You are sent to the SlickPay payment page. The plan starts after SlickPay confirms the payment." />
        <PlanCards
          plans={paidPlans}
          currentPlan={plan.id}
          onChoose={choose}
          busyPlan={busyPlan}
          payment={data.payment}
          cta="Pay for"
        />
        <p className="small muted mt-12">
          <Icon name="shield" size={14} /> No payment is simulated. Your plan changes only after SlickPay confirms the payment.
        </p>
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
          <Icon name="shield" size={14} /> Credits do not expire on the Base plan. Each live lead costs 5 credits.
        </p>
      </Card>
    </div>
  )
}
